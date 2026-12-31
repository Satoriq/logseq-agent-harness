import type { ModelChoice } from '../../../core/src/contracts/orchestrator-settings.ts';
import type { WorkLimits } from '../../../core/src/contracts/work-limits.ts';
import type { ContentReview } from '../approvals/content-review/index.ts';
import { charactersOf } from '../chats/kraken/earlier-chat.ts';
import type { AuditLog } from '../observability/audit-log/index.ts';
import type { Policy } from '../policy/privacy-policy/index.ts';
import { ToolInputError } from '../tools/tool-contracts/index.ts';
import type { Provider, Effort } from './provider-types.ts';

const AUDIT_CHAT = 'orchestrator';
const TIMEOUT_MS = 300_000;
/** More would fit into most models, but they miss more of it. */
const MAX_TEXT_CHARACTERS = 24_000;
/** The rest of a small context is for the task and the answer. */
const TEXT_PERCENT = 40;
const MAX_ATTEMPTS = 2;
const FORMAT_REMINDER = 'Your last answer was not one valid JSON object. Answer with the JSON object only.';

export const BACKGROUND_ERROR = {
  noModel: 'This model is not available in the Orchestrator. Choose another one in the Model menu.',
  format: 'The model did not keep to the answer format. A larger one usually does.',
  changed: 'It stopped because your privacy rules changed. Continue reads the notes again.',
} as const;

/** The answer can't be used, so the model gets a second try. */
export class AnswerFormatError extends Error {}

/** `maxCharacters`: how much note text fits into one question. */
export type BackgroundModel = { provider: Provider; id: string; label: string; maxCharacters: number };

export type BackgroundDeps = {
  /** In the audit log, and in what the review of banned words records. */
  tool: string;
  providers: () => readonly Provider[];
  limits: () => Promise<WorkLimits>;
  policy: Policy;
  review?: ContentReview | undefined;
  audit?: Pick<AuditLog, 'record'> | undefined;
};

export type BackgroundQuestion<T> = {
  filter?: true;
  effort?: Effort;
  check?: () => void;
  model: BackgroundModel;
  /** What it is about, for the records. */
  about: { id: string; step: string };
  systemPrompt: string;
  /** Notes. They are data, and the review leaves out lines with banned words. */
  text: string;
  sentUuids: string[];
  signal: AbortSignal;
  /** Throws AnswerFormatError for an answer of the wrong form. */
  parse: (reply: string) => T;
};

/** The JSON object in a reply. Small models put words or a code fence around it. */
export function jsonIn(reply: string): unknown {
  const start = reply.indexOf('{');
  const end = reply.lastIndexOf('}');
  if (start === -1 || end < start) throw new AnswerFormatError('the answer has no JSON object');

  try {
    return JSON.parse(reply.slice(start, end + 1));
  } catch (error) {
    throw new AnswerFormatError('the answer is not valid JSON', { cause: error });
  }
}

/** Single questions to a model without tools, while nobody waits in a chat. Each one knows only its own text. */
export class BackgroundQuestions {
  readonly #dependencies: BackgroundDeps;

  #filterRevision = 0;

  constructor(dependencies: BackgroundDeps) {
    this.#dependencies = dependencies;
  }

  /** Warm only the selected CLI, never a model call. Older turns can finish using their own prompt. */
  async prepareFilter(choice?: ModelChoice & { effort: Effort; prompt: () => Promise<string> }) {
    const revision = ++this.#filterRevision;
    const providers = this.#dependencies.providers();
    const selected = providers.find((provider) => provider.id === choice?.provider);

    for (const provider of providers) {
      if (provider !== selected) void provider.prepareFilter?.().catch(() => undefined);
    }

    if (!choice || !selected?.prepareFilter || selected.locality !== 'cloud') return;

    const [target, systemPrompt] = await Promise.all([this.model(choice), choice.prompt()]);

    if (revision === this.#filterRevision) {
      await selected.prepareFilter({ model: target.id, effort: choice.effort, systemPrompt });
    }
  }

  async model({ provider: providerId, model: id }: ModelChoice): Promise<BackgroundModel> {
    const provider = this.#dependencies.providers().find((candidate) => candidate.id === providerId);
    const model = (await provider?.models())?.find((candidate) => candidate.id === id);
    if (!provider?.complete || !model) throw new ToolInputError(BACKGROUND_ERROR.noModel);

    const { contextWindowTokens: window } = model;
    const share = window === undefined ? MAX_TEXT_CHARACTERS : charactersOf(window, TEXT_PERCENT);
    return { provider, id, label: model.label, maxCharacters: Math.min(MAX_TEXT_CHARACTERS, share) };
  }

  /** Small models sometimes add words around their answer, so they get a second try. */
  async ask<T>(asked: BackgroundQuestion<T>): Promise<T> {
    const { policy } = this.#dependencies;
    const { revision } = policy;
    const text = await this.#reviewed(asked);

    for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt += 1) {
      asked.signal.throwIfAborted();
      if (policy.revision !== revision) throw new Error(BACKGROUND_ERROR.changed);

      const reply = await this.#send(asked, attempt === 1 ? text : `${text}\n\n${FORMAT_REMINDER}`);

      try {
        return asked.parse(reply);
      } catch (error) {
        if (!(error instanceof AnswerFormatError)) throw error;
      }
    }

    throw new Error(BACKGROUND_ERROR.format);
  }

  async #send<T>(
    { model, systemPrompt, sentUuids, signal, effort, check, filter }: BackgroundQuestion<T>,
    question: string,
  ): Promise<string> {
    const { limits, audit, tool } = this.#dependencies;
    const { provider, id } = model;
    const { locality } = provider;
    const work = await limits();
    signal.throwIfAborted();
    check?.();
    void audit?.record({ kind: 'tool', chatId: AUDIT_CHAT, tool, locality, sentUuids, hiddenCount: 0 });
    const reply = await provider.complete?.({
      ...(filter ? { filter } : {}),
      ...{ model: id, systemPrompt, question, limits: work, ...(effort ? { effort } : {}) },
      signal: AbortSignal.any([signal, AbortSignal.timeout(TIMEOUT_MS)]),
    });
    return reply ?? '';
  }

  /** Nobody may be there to answer a card, so a line with a banned word is left out. */
  async #reviewed<T>({ model, about, text }: BackgroundQuestion<T>): Promise<string> {
    const { review, tool } = this.#dependencies;
    const place = {
      ...{ preview: true, chatId: `${tool}:${about.id}`, turnId: about.step },
      ...{ recipient: model.provider.id, what: tool },
    };
    return (await review?.reviewText(text, place))?.text ?? text;
  }
}
