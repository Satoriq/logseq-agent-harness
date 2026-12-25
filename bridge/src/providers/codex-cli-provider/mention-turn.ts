import { readRecord, readText } from '../../../../core/src/shared/field-readers.ts';
import { readNumericUsage } from '../provider-utils.ts';
import type { CompletionMetrics } from './complete.ts';

type Fields = Record<string, unknown>;

/** Anything else is a tool, which a quick reply must never use. */
const ALLOWED_ITEMS: ReadonlySet<unknown> = new Set(['agentMessage', 'userMessage', 'reasoning']);

export const mentionUnavailable = (): Error => new Error('Codex @ai server unavailable');

/** One question in its own thread, from the App Server's notifications to the finished answer. */
export class MentionTurn {
  readonly #metrics: CompletionMetrics;
  readonly #answer = Promise.withResolvers<string>();
  #id: string | undefined;
  #text = '';

  readonly #handlers: Readonly<Record<string, (params: Fields) => void>> = {
    'turn/started': ({ turn }) => this.confirm(readText(readRecord(turn).id)),
    'thread/closed': () => this.fail(),
    'item/agentMessage/delta': () => this.#metrics.onText(),
    'item/started': (params) => this.#receiveItem(params),
    'item/completed': (params) => this.#completeItem(params),
    'thread/tokenUsage/updated': ({ tokenUsage }) => this.#receiveUsage(readRecord(readRecord(tokenUsage).total)),
    'turn/completed': ({ turn }) => this.#complete(readRecord(turn)),
    error: ({ willRetry }) => {
      if (!willRetry) this.fail();
    },
  };

  constructor(metrics: CompletionMetrics) {
    this.#metrics = metrics;
    // The server can close before anyone waits for the answer.
    this.#answer.promise.catch(() => undefined);
  }

  get id(): string | undefined {
    return this.#id;
  }

  get answer(): Promise<string> {
    return this.#answer.promise;
  }

  readonly fail = (): void => this.#answer.reject(mentionUnavailable());

  /** Codex names the turn twice, in its response and in a notification. Both must agree. */
  confirm(id: string | undefined): void {
    if (!id || (this.#id && this.#id !== id)) this.fail();
    else this.#id = id;
  }

  receive(method: unknown, params: Fields): void {
    const isOtherTurn = params.turnId && this.#id && params.turnId !== this.#id;
    if (!isOtherTurn) this.#handlers[String(method)]?.(params);
  }

  /** Fails unless the item belongs to this turn and is no tool. */
  #receiveItem({ turnId, item }: Fields): boolean {
    const isExpected = this.#id !== undefined && turnId === this.#id && ALLOWED_ITEMS.has(readRecord(item).type);
    if (!isExpected) this.fail();

    return isExpected;
  }

  #completeItem(params: Fields): void {
    const { type, text } = readRecord(params.item);
    if (!this.#receiveItem(params) || type !== 'agentMessage' || typeof text !== 'string') return;

    this.#metrics.onText();
    this.#text = text;
  }

  #receiveUsage(total: Fields): void {
    this.#metrics.onUsage(
      readNumericUsage({
        input_tokens: total.inputTokens,
        cached_input_tokens: total.cachedInputTokens,
        output_tokens: total.outputTokens,
        reasoning_output_tokens: total.reasoningOutputTokens,
      }),
    );
  }

  #complete({ id, status }: Fields): void {
    const isAnswered = status === 'completed' && this.#id !== undefined && id === this.#id && this.#text !== '';
    if (isAnswered) this.#answer.resolve(this.#text);
    else this.fail();
  }
}
