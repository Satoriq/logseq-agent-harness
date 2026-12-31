import { createHash } from 'node:crypto';
import { applyFailure, rejection } from './approval-outcome.ts';
import { plainOutput } from '../../../../core/src/tools/plain-output.ts';
import { appCategoryOf, appMayApply, approvalPolicy, autoApproveCategoryOf } from './approval-policy.ts';
import type { ApprovalView } from '../../approvals/approval-queue/index.ts';
import { ASK_FOR_ALL } from '../../../../core/src/contracts/orchestrator-settings.ts';
import { UNDONE_DETAIL } from '../../../../core/src/contracts/approval.ts';
import type { ApprovalDecision } from '../../../../core/src/contracts/approval.ts';
import { TOOL_ERROR } from '../../../../core/src/tools/tool-errors.ts';
import { ToolInputError } from '../tool-contracts/index.ts';
import type { ToolContext, ToolDef, ToolOutput } from '../tool-contracts/index.ts';
import type { AiTag, AiTagger } from './ai-tag.ts';
import { AbortedApply } from './batch-apply.ts';
import { guardCloudReaders } from './cloud-readers-guard.ts';
import { guardFollowedNotes } from './followed-notes-guard.ts';
import { GraphWriter } from './graph-writer.ts';
import { guardProjectReaders } from './project-audience.ts';
import type { Applied, Prepared, WriteToolDeps } from './types.ts';
import { VisibleNotes } from './visible-notes.ts';

const LINK_WARNING = /^Contains \d+ web link\(s\): /;

const LINK_BLOCK = /^ *- +(?:\[[^[\]\n]+\]\((https?:\/\/[^\s<>]+)\)|(https?:\/\/[^\s<>]+)) *$/iu;

/** A link in a larger change must never grant that change automatic approval. */
function linkScope(tool: string, { approval, asksInChats }: Prepared, { toolContext, writer }: WriteCall) {
  const { chatId, client } = toolContext;
  const { alwaysAsk, offersChat } = approval;
  if (tool !== 'insert_blocks' || !chatId || client || alwaysAsk || offersChat || asksInChats) return;

  if (!onlyLinks(approval)) return;

  // Do not expose a graph folder in chat metadata, or carry approval over to a copied chat.
  const scope = createHash('sha256')
    .update(JSON.stringify([writer.place, chatId]))
    .digest('hex');
  return { chatId, scope };
}

/** Auto-applied edits and deletes wait this long, so you can Abort them. */
export const AUTO_GRACE_MS = 2000;
/** Undo is kept for this many recent changes, until the Orchestrator restarts. */
const MAX_UNDOS = 200;

/** These flows actually write the AI tag. Deletes and privacy marks must not create an unrelated tag. */
const AI_TAG_WRITES = new Set([
  'insert_blocks',
  'record_in_project',
  'save_image',
  'start_investigation',
  'update_blocks',
  'create_task',
  'start_plan',
  'create_page',
  'remember',
  'save_chat',
]);

/** One call of a write tool: what was asked, by whom, and the graph it goes to. */
export type WriteCall = {
  toolArguments: Record<string, unknown>;
  toolContext: ToolContext;
  writer: GraphWriter;
  notes: VisibleNotes;
  aiTag: AiTag | null;
};

/** Checks the request and builds its card. Nothing is written here. */
export type PrepareWrite = (call: WriteCall) => Promise<Prepared>;

type ShownCard = { toolName: string; prepared: Prepared; call: WriteCall; view: ApprovalView };
type Resolution = { outcome: 'applied' | 'rejected' | 'failed' | 'aborted'; detail: string; targetUuids: string[] };

/**
 * Nothing is written until you click Apply on the card in the panel:
 *   check (target visible to this model, graph in writeGraphs, content rules)
 *   → preview (CLI --dry-run where the CLI supports it, otherwise built from a read)
 *   → approval card → Apply runs exactly the previewed command → result back to the model.
 */
export class ApprovalFlow {
  readonly #dependencies: WriteToolDeps;
  readonly #aiTagger: AiTagger;
  readonly #undos = new Map<string, () => Promise<void>>();
  /** Chats whose local model may write where cloud models read, until the Orchestrator restarts. */
  readonly #openChats = new Set<string>();

  constructor(dependencies: WriteToolDeps, aiTagger: AiTagger) {
    this.#dependencies = dependencies;
    this.#aiTagger = aiTagger;
  }

  /** The `run` of a write tool: prepare → card → apply or not → tell the model. */
  runner(toolName: string, prepareWrite: PrepareWrite): ToolDef['run'] {
    return async (toolArguments, toolContext) => {
      if (!toolContext.approve) throw new ToolInputError(TOOL_ERROR.writesNeedPanel);

      await this.#dependencies.ensureGraph();
      const writer = GraphWriter.forOpenGraph(this.#dependencies);
      this.#aiTagger.track(writer);
      const aiTag = AI_TAG_WRITES.has(toolName) ? await this.#aiTagger.forWrite(writer) : null;

      const notes = await this.#notesFor(toolContext);
      const call: WriteCall = { toolArguments, toolContext, writer, notes, aiTag };
      const prepared = await this.#guarded(await prepareWrite(call), call);

      try {
        const { linkConsent } = this.#dependencies;
        const links = linkConsent && linkScope(toolName, prepared, call);
        const isAutoApproved =
          (links ? await linkConsent.allowed(links.chatId, links.scope) : false) ||
          (await this.#isAutoApproved(toolName, prepared, toolContext));
        const { view, decision } = await toolContext.approve(
          approvalOptions({ toolName, prepared, call }, isAutoApproved, Boolean(links)),
        );

        if (links && view.offersLinks && rememberForChat(decision)) {
          await linkConsent.remember(links.chatId, links.scope);
        }

        return await this.#settle({ toolName, prepared, call, view: view as ApprovalView }, decision);
      } finally {
        await prepared.cleanup?.();
      }
    };
  }

  /** Adds the warnings that no setting may skip. */
  async #guarded(prepared: Prepared, call: WriteCall): Promise<Prepared> {
    const { chatId, client } = call.toolContext;
    const checked = await guardProjectReaders(prepared, call);
    const isAllowed = chatId !== undefined && this.#openChats.has(chatId);
    const warned = isAllowed ? checked : await guardCloudReaders(checked, call);
    return guardFollowedNotes(warned, call.notes, { isApp: client !== undefined });
  }

  /** A connection tied to one project can change only what is in it. */
  async #notesFor({ project, locality }: ToolContext): Promise<VisibleNotes> {
    const limit = project?.isLimit ? await project.members() : undefined;
    return new VisibleNotes(this.#dependencies, locality, limit);
  }

  /** Takes back a change that offered Undo, and says so on its card. False when it isn't known any more. */
  async undo(approvalId: string): Promise<boolean> {
    const undo = this.#undos.get(approvalId);
    if (!undo) return false;

    this.#undos.delete(approvalId);

    try {
      await undo();
      return true;
    } catch (error) {
      this.#undos.set(approvalId, undo);
      throw error;
    }
  }

  #keepUndo(card: ShownCard, { undo, targetUuids }: Applied): void {
    if (!undo) return;

    const [oldest] = this.#undos.keys();
    if (this.#undos.size >= MAX_UNDOS && oldest !== undefined) this.#undos.delete(oldest);

    this.#undos.set(card.view.id, async () => {
      await this.#requireSameGraph(card.call.writer);
      await undo();
      this.#dependencies.onApplied?.();
      this.#record(card, { outcome: 'aborted', detail: UNDONE_DETAIL, targetUuids });
    });
    // A memory saved without asking has had its Undo on the card from the start.
    if (card.prepared.approval.undoable !== true) card.call.toolContext.undoable?.(card.view);
  }

  /** A card can wait while you switch graphs, and it was made for the graph it came from. */
  async #requireSameGraph(writer: GraphWriter): Promise<void> {
    await this.#dependencies.ensureGraph();

    if (!writer.isForOpenGraph) {
      throw new Error(`Logseq is on another graph now, so nothing was changed in "${writer.graph}".`);
    }
  }

  /**
   * The boxes cover blocks, tasks and pages, never memory: that has its own setting, and skips the
   * card only for what the user typed (memory-saving). A warning always gets the card.
   */
  async #isAutoApproved(toolName: string, prepared: Prepared, toolContext: ToolContext): Promise<boolean> {
    if (toolContext.requireMemoryApproval) return false;
    if (prepared.isSilent) return true;

    const hasWarnings = prepared.approval.warnings.length > 0;

    if (toolContext.client) return this.#appMayApply(toolName, prepared);

    const autoApprove = toolContext.auto ?? (await this.#dependencies.autoApprove?.()) ?? null;
    const decision = approvalPolicy({
      toolName,
      hasWarnings,
      panel: autoApprove,
      mode: this.#dependencies.autoApply,
    });
    if (decision === 'check-ownership') return this.#touchesOnlyOwnBlocks(prepared, toolContext.chatId);

    return decision;
  }

  async #appMayApply(toolName: string, { appCategory, approval }: Prepared): Promise<boolean> {
    const access = (await this.#dependencies.appAccess?.()) ?? ASK_FOR_ALL;
    return appMayApply(appCategory ?? appCategoryOf(toolName), approval.warnings.length > 0, access);
  }

  /** "own": edits/deletes skip the card too, if every block they touch was added by the AI in this chat. */
  async #touchesOnlyOwnBlocks({ ownTargets }: Prepared, chatId: string | undefined): Promise<boolean> {
    if (!chatId || !this.#dependencies.own || !ownTargets || ownTargets.length === 0) return false;

    const ownBlockIds = await this.#dependencies.own.list(chatId);
    return ownTargets.every((uuid) => ownBlockIds.has(uuid.toLowerCase()));
  }

  async #settle(card: ShownCard, decision: ApprovalDecision): Promise<ToolOutput> {
    if (decision.decision !== 'apply') {
      const { message, ...result } = rejection(decision);
      this.#record(card, { ...result, targetUuids: card.prepared.targetUuids });
      return plainOutput(message);
    }

    const { chatId } = card.call.toolContext;
    if (decision.isForChat && card.view.offersChat && chatId !== undefined) this.#openChats.add(chatId);

    try {
      const applied = await this.#apply(card, decision);
      this.#record(card, { outcome: 'applied', detail: applied.short, targetUuids: applied.targetUuids });
      this.#keepUndo(card, applied);
      return plainOutput(`Applied: ${applied.summary}`);
    } catch (error) {
      const { message, ...result } = applyFailure(card.toolName, error as Error);
      this.#record(card, { ...result, targetUuids: card.prepared.targetUuids });
      return plainOutput(message);
    }
  }

  async #apply({ prepared, call, view }: ShownCard, decision: ApprovalDecision): Promise<Applied> {
    if (decision.signal?.aborted) throw new AbortedApply(0, 1);

    const { toolContext, writer } = call;
    await this.#requireSameGraph(writer);

    const applied = await prepared.apply({
      ...(decision.signal ? { signal: decision.signal } : {}),
      isUnreviewed: decision.reason === 'auto',
      progress: (completedCount, totalCount) => toolContext.progress?.(view, completedCount, totalCount),
    });

    this.#dependencies.onApplied?.();

    if (applied.created?.length && toolContext.chatId && this.#dependencies.own) {
      await this.#dependencies.own.add(toolContext.chatId, applied.created);
    }

    return applied;
  }

  #record({ toolName, call, view }: ShownCard, { outcome, detail, targetUuids }: Resolution): void {
    const { toolContext } = call;
    toolContext.resolved?.(view, outcome, detail);
    void this.#dependencies.audit?.record({
      kind: 'write',
      chatId: toolContext.chatId ?? 'cli',
      ...(toolContext.turnId ? { turnId: toolContext.turnId } : {}),
      ...(toolContext.client ? { client: toolContext.client } : {}),
      tool: toolName,
      outcome,
      targetUuids,
      locality: toolContext.locality,
    });
  }
}

function onlyLinks({ body, warnings }: Prepared['approval']) {
  if (body.kind !== 'blocks' || warnings.length !== 1 || !LINK_WARNING.test(warnings[0] ?? '')) {
    return false;
  }

  for (const line of body.text.split('\n')) {
    if (!isLinkLine(line)) return false;
  }

  return true;
}

function isLinkLine(line: string) {
  const link = LINK_BLOCK.exec(line);
  const url = link?.[1] ?? link?.[2];
  return Boolean(url && URL.canParse(url));
}

function approvalOptions(
  { toolName, prepared, call: { toolContext, writer } }: Omit<ShownCard, 'view'>,
  isAutoApproved: boolean,
  offersLinks: boolean,
) {
  return {
    ...prepared.approval,
    ...(offersLinks && !isAutoApproved ? { offersLinks: true as const } : {}),
    // An app has no window that shows which graph it works in, and two can be open.
    ...(toolContext.client ? { target: `graph "${writer.graph}", ${prepared.approval.target}` } : {}),
    ...(prepared.asksInChats && !toolContext.client ? { alwaysAsk: true as const } : {}),
    // Edits/deletes get a short window to Abort when they're applied without a click.
    graceMs: autoApproveCategoryOf(toolName) === 'writes' || prepared.isSilent ? 0 : AUTO_GRACE_MS,
    ...(isAutoApproved ? { auto: true as const } : {}),
  };
}

function rememberForChat(decision: ApprovalDecision) {
  return decision.decision === 'apply' && decision.isForChat;
}
