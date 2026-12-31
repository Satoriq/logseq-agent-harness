import { safeException } from '../../observability/orchestrator-logger/graph-exception.ts';
import { GraphError } from '../../graph/graph-reader/index.ts';
import { log } from '../../observability/orchestrator-logger/index.ts';
import { setTimeout as delay } from 'node:timers/promises';
import type { ContentReview } from '../../approvals/content-review/index.ts';
import { ReviewAbortedError } from '../../approvals/content-review/index.ts';
import type { ContextItem } from '../../chats/chat-store/index.ts';
import { MAX_CONTEXT_CHARS, renderAttachedContextUpdates } from '../../chats/context-renderer.ts';
import type { AttachedContextVersion, IncrementalAttachedContext } from '../../chats/context-renderer.ts';
import type { AuditLog } from '../../observability/audit-log/index.ts';
import type { TurnInfo } from '../../providers/provider-types.ts';
import { answeringRecipients, recipientKey } from '../../providers/turn-prompt.ts';
import { deleteOldest } from '../../shared/map-utils.ts';
import type { ReadToolDeps } from '../../tools/graph-read-contracts.ts';
import type { RuntimeGraph, RuntimeStorage, RuntimeTools } from './runtime-services.ts';
import type { RuntimeOptions } from './types.ts';
import { WithheldNotes } from './withheld-notes.ts';

const MAX_CONTEXT_RECIPIENTS = 160;
const MAX_CONTEXT_VERSIONS_PER_RECIPIENT = 100;

const READ_RETRY_DELAY_MS = 250;
const TRANSIENT_GRAPH_ERROR = /^(graph-not-open|graph-unavailable|exit-1|busy|server-unavailable)$/iu;

type ContextVersions = Map<string, AttachedContextVersion>;

export type AttachedContextDependencies = {
  graph: ReadToolDeps;
  review: ContentReview;
  audit: AuditLog;
};

/** Which step the rendering reached, for the log when it fails. */
class Progress {
  #stage = 'versions';
  #attempt = 1;

  enter(stage: string): void {
    this.#stage = stage;
  }

  retry(): void {
    this.#attempt += 1;
  }

  isReadingGraph(): boolean {
    return this.#stage === 'ensure-graph' || this.#stage === 'render-item';
  }

  fields(): { stage: string; attempt: number } {
    return { stage: this.#stage, attempt: this.#attempt };
  }
}

function reviewRequest({ chatId, turnId, preview, providerId, locality }: TurnInfo) {
  return {
    chatId,
    turnId,
    preview: Boolean(preview),
    recipient: providerId ?? locality,
    what: 'the page and blocks attached to your message',
  };
}

function versionKey(entry: AttachedContextVersion): string {
  return `${entry.uuid}:${entry.metadata ? 'm' : ''}${entry.text ? 't' : ''}`;
}

/**
 * Renders the pages attached to a message. The cache holds UUIDs, requested view flags and SHA-256
 * fingerprints only. It makes repeated page context incremental without keeping another copy of the
 * user's graph text in memory.
 */
export class AttachedContext {
  readonly #dependencies: AttachedContextDependencies;
  readonly #versionsByRecipient = new Map<string, ContextVersions>();
  readonly #withheldNotes = new WithheldNotes();

  constructor(dependencies: AttachedContextDependencies) {
    this.#dependencies = dependencies;
  }

  /** The recipient no longer holds what it was sent, so the next message repeats it in full. */
  forget(chatId: string, recipient: string): void {
    for (const key of answeringRecipients(chatId, recipient)) this.#versionsByRecipient.delete(key);
  }

  async render(items: ContextItem[], turn: TurnInfo): Promise<string> {
    if (!items.some((item) => item.metadata || item.text)) return '';

    if (turn.attachedChars === 0) {
      turn.notice?.(
        'Attached notes omitted because the context budget is zero. Check Limits and timeouts.',
        'context.zero_budget',
      );
      return '';
    }

    const progress = new Progress();

    try {
      return await this.#renderReviewed(items, turn, progress);
    } catch (error) {
      // Abort on a banned-words card stops the turn; nothing may be sent without this context.
      if (error instanceof ReviewAbortedError) throw error;

      const reading = progress.isReadingGraph();
      const code = reading ? 'context.graph_read' : 'context.processing';
      log.warn('Attached context failed', { code, ...progress.fields(), ...safeException(error) });
      turn.notice?.(
        reading
          ? 'Attached notes omitted because the graph could not be read. Check Logseq and the graph timeout.'
          : 'Attached notes omitted because processing failed. Check the Orchestrator log for the failed stage.',
        code,
      );
      return '';
    }
  }

  async #renderReviewed(items: ContextItem[], turn: TurnInfo, progress: Progress): Promise<string> {
    const versions = this.#versionsForTurn(turn);
    // Only a recipient that still holds earlier prompts may skip an unchanged page. The others
    // replay typed messages only, so they get every attached page in full each time.
    const known = turn.keepsContext === true ? [...versions.values()] : [];
    const rendered = await this.#readWithRetry(progress, () =>
      renderAttachedContextUpdates(this.#dependencies.graph, items, {
        locality: turn.locality,
        known,
        stage: (stage) => progress.enter(stage),
        maxChars: turn.attachedChars,
      }),
    );

    progress.enter('notify');
    this.#withheldNotes.report(rendered.withheld, turn);

    if (rendered.truncated) {
      turn.notice?.(
        `Context limit reached. Selected notes were truncated at ${turn.attachedChars ?? MAX_CONTEXT_CHARS} characters. Ask for the remaining blocks or adjust the attached notes percentage.`,
        'context.truncated',
      );
    }

    progress.enter('review');
    const reviewed = await this.#dependencies.review.reviewText(rendered.output.text, reviewRequest(turn));
    if (reviewed.aborted) throw new ReviewAbortedError();

    // A denied banned-word block must be retried next time, not remembered as model context.
    // Otherwise each complete changed item becomes the new baseline for this one recipient.
    if (!turn.preview && reviewed.denied === 0) {
      progress.enter('audit');
      await this.#auditSent(rendered, turn);
      progress.enter('remember');
      rememberDelivered(versions, rendered);
    }

    return reviewed.text;
  }

  /**
   * A transient CLI error can occur during a Logseq refresh. Retry only the read,
   * never repeat review or audit, and leave timeout retries to the CLI.
   */
  async #readWithRetry<Rendered>(progress: Progress, read: () => Promise<Rendered>): Promise<Rendered> {
    const { reader } = this.#dependencies.graph;
    const { graph } = reader;

    try {
      return await read();
    } catch (error) {
      if (!(error instanceof GraphError) || !TRANSIENT_GRAPH_ERROR.test(error.code)) throw error;

      log.warn('Attached context retry', { ...progress.fields(), ...safeException(error) });
      await delay(READ_RETRY_DELAY_MS);
      if (reader.graph !== graph) throw error;

      progress.retry();
      return read();
    }
  }

  /** A preview reads what the recipient holds but must not start remembering it. */
  #versionsForTurn(turn: TurnInfo): ContextVersions {
    if (!turn.preview) return this.#versionsFor(turn);

    return this.#versionsByRecipient.get(recipientKey(turn)) ?? new Map<string, AttachedContextVersion>();
  }

  #versionsFor(turn: TurnInfo): ContextVersions {
    const key = recipientKey(turn);
    const known = this.#versionsByRecipient.get(key);
    if (known) return known;

    if (this.#versionsByRecipient.size >= MAX_CONTEXT_RECIPIENTS) deleteOldest(this.#versionsByRecipient);

    const versions: ContextVersions = new Map();
    this.#versionsByRecipient.set(key, versions);
    return versions;
  }

  async #auditSent({ output }: IncrementalAttachedContext, { chatId, turnId, locality }: TurnInfo): Promise<void> {
    if (output.sentUuids.length === 0) return;

    await this.#dependencies.audit.record({
      kind: 'tool',
      chatId,
      turnId,
      tool: 'context',
      locality,
      sentUuids: output.sentUuids,
      hiddenCount: output.hiddenCount,
    });
  }
}

function rememberDelivered(versions: ContextVersions, rendered: IncrementalAttachedContext): void {
  for (const key of rendered.removals) versions.delete(key);

  for (const version of rendered.updates) {
    versions.delete(versionKey(version));
    versions.set(versionKey(version), version);
  }

  while (versions.size > MAX_CONTEXT_VERSIONS_PER_RECIPIENT) deleteOldest(versions);
}

export function createAttachedContext(
  { config }: RuntimeOptions,
  { graph, review, audit }: Pick<RuntimeStorage & RuntimeGraph & RuntimeTools, 'graph' | 'review' | 'audit'>,
): AttachedContext {
  return new AttachedContext({
    graph: {
      reader: graph.reader,
      policy: graph.policy,
      ensureGraph: () => graph.guard.ensureGraphOpen(),
      propertyMode: config.readProperties,
    },
    review,
    audit,
  });
}
