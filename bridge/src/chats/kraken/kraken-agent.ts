import { WORK_DEFAULTS } from '../../../../core/src/contracts/work-limits.ts';
import type { Provider, ProviderEvent, TurnRequest } from '../../providers/provider-types.ts';
import { SeparateSession } from '../../providers/separate-session.ts';
import type { StoredMessage } from '../chat-store/index.ts';
import { KRAKEN_STEP, KRAKEN_TEXT } from './kraken-constants.ts';
import { REPORT_HEADING } from './kraken-prompts.ts';

export type Usage = Record<string, number>;

/**
 * One read-only agent on the chat's model, in a session of its own. It works under the ids of the reply
 * it helps, so its steps, banned-words cards and Stop belong to that reply. Its text never reaches the chat.
 */
export class KrakenAgent {
  readonly #provider: Provider;
  readonly #request: TurnRequest;
  readonly #session = new SeparateSession();
  #messages: StoredMessage[] = [];
  #usage: Usage = {};
  #requestCount = 0;

  constructor(provider: Provider, request: TurnRequest) {
    this.#provider = provider;
    this.#request = request;
  }

  /** What all of its requests cost so far, including one that failed. */
  get usage(): Usage {
    return this.#usage;
  }

  async research(messages: StoredMessage[]): Promise<string> {
    this.#messages = messages;
    return this.#ask(this.#request);
  }

  /** Another request to the same agent. Providers without sessions get its earlier messages again. */
  async followUp(text: string): Promise<string> {
    const { turnId } = this.#request;
    this.#messages = [
      ...this.#messages,
      { id: turnId, role: 'user', ts: Date.now(), parts: [{ type: 'text', text }], meta: { turnId } },
    ];
    return this.#ask({});
  }

  /** Found notes, picked skills and the project go with the first request; the later ones build on it. */
  async #ask({
    retrievalContext,
    skills,
    project,
  }: Pick<TurnRequest, 'retrievalContext' | 'skills' | 'project'>): Promise<string> {
    this.#requestCount += 1;
    const replyParts: string[] = [];
    const result = await this.#provider.runTurn({
      ...this.#request,
      messages: this.#messages,
      mode: 'kraken',
      // A plan is for the model that answers.
      plan: undefined,
      web: krakenSearchesWeb(this.#request),
      retrievalContext,
      skills,
      project,
      separateSession: this.#session,
      // The turn inspector shows the prompt of the answer, not this one.
      capture: undefined,
      emit: (event) => {
        if (event.type === 'text.delta') replyParts.push(event.text);
        else this.#request.emit(ownEvent(event, this.#requestCount));
      },
    });
    this.#usage = addUsage(this.#usage, result.usage);
    if (result.stopReason !== 'end') throw new Error(result.error ?? KRAKEN_TEXT.stoppedEarly);

    const report = reportFrom(replyParts.join(''));
    if (report === '') throw new Error(KRAKEN_TEXT.noReport);

    this.#remember(report);
    return report;
  }

  #remember(report: string): void {
    const { id: provider, locality } = this.#provider;
    const { turnId } = this.#request;
    this.#messages = [
      ...this.#messages,
      {
        id: turnId,
        role: 'assistant',
        ts: Date.now(),
        parts: [{ type: 'text', text: report }],
        meta: { turnId, provider, locality },
      },
    ];
  }
}

/**
 * Notes and the open web meet in this agent only where the user allows both: the globe of the chat, and Kraken's own
 * setting. Its steps show in the chat, and its pages wait for the same card as the chat's (WebPageReview).
 */
export function krakenSearchesWeb({ web, limits = WORK_DEFAULTS }: Pick<TurnRequest, 'web' | 'limits'>): boolean {
  return web && limits.krakenWeb;
}

/** The answering model numbers its calls the same way, so Kraken's get names of their own. */
function ownEvent(event: ProviderEvent, requestNumber: number): ProviderEvent {
  return 'callId' in event ? { ...event, callId: `${KRAKEN_STEP}-${requestNumber}-${event.callId}` } : event;
}

/** Without what the model wrote between its reads. */
function reportFrom(reply: string): string {
  const start = reply.lastIndexOf(REPORT_HEADING);
  return (start === -1 ? reply : reply.slice(start + REPORT_HEADING.length)).trim();
}

export function addUsage(first: Usage, second: Usage = {}): Usage {
  const names = new Set([...Object.keys(first), ...Object.keys(second)]);
  return Object.fromEntries([...names].map((name) => [name, (first[name] ?? 0) + (second[name] ?? 0)]));
}
