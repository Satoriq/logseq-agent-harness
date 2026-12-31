import {
  parseOrchestratorEvent,
  readOrchestratorEventEnvelope,
} from '../../../../core/src/contracts/orchestrator-event-parser.ts';
import { ORCHESTRATOR_EVENT, orchestratorEvent } from '../../../../core/src/contracts/orchestrator-events.ts';
import { parseJson } from '../../shared/json-utils.ts';
import { EVENT_STREAM } from './orchestrator-client-constants.ts';
import type { OrchestratorTransport } from './orchestrator-transport.ts';
import type { ChatSubscriber } from './types.ts';

const FRAME_BOUNDARY = '\n\n';

type EventBatch = { events: unknown[]; gap: boolean; epoch: string };

function frameData(frame: string): unknown[] {
  return frame
    .split('\n')
    .filter((line) => line.startsWith(EVENT_STREAM.dataPrefix))
    .map((line) => parseJson(line.slice(EVENT_STREAM.dataPrefix.length)));
}

/**
 * Follows one chat's events. Reconnects with backoff and resumes from the last
 * seq it saw, so nothing is lost. A restarted Orchestrator counts from 1 again, so it is read from the start.
 */
export class ChatEventStream {
  readonly #transport: OrchestratorTransport;
  readonly #chatId: string;
  readonly #subscriber: ChatSubscriber;
  readonly #abortController = new AbortController();
  #lastSequence: number;
  /** The Orchestrator process that #lastSequence belongs to. Kept across reconnects, because a restart also cuts the connection. */
  #epoch: string | null = null;
  #retryDelayMs: number = EVENT_STREAM.firstRetryDelayMs;

  constructor(
    transport: OrchestratorTransport,
    { chatId, after, subscriber }: { chatId: string; after: number; subscriber: ChatSubscriber },
  ) {
    this.#transport = transport;
    this.#chatId = chatId;
    this.#lastSequence = after;
    this.#subscriber = subscriber;
  }

  stop(): void {
    this.#abortController.abort();
  }

  async run(): Promise<void> {
    this.#subscriber.onState({ state: 'connecting', mode: this.#transport.mode });

    while (!this.#isStopped()) {
      try {
        if (this.#transport.mode === 'direct') await this.#followDirect();
        else await this.#followByProxy();
      } catch (error) {
        if (this.#isStopped()) return;
        if (this.#transport.mode === 'direct' && this.#transport.fallBackToProxy(error)) continue;

        await this.#waitToRetry(error);
      }
    }
  }

  #isStopped(): boolean {
    return this.#abortController.signal.aborted;
  }

  async #waitToRetry(error: unknown): Promise<void> {
    this.#subscriber.onState({
      state: 'retrying',
      mode: this.#transport.mode,
      error: (error as Error).message,
    });
    await new Promise((resolve) => setTimeout(resolve, this.#retryDelayMs));
    this.#retryDelayMs = Math.min(this.#retryDelayMs * 2, EVENT_STREAM.maxRetryDelayMs);
  }

  #path(waitSeconds = 0): string {
    const wait = waitSeconds > 0 ? `&wait=${waitSeconds}` : '';
    // caps=approvals tells the orchestrator this panel can show approval cards (otherwise writes fail fast).
    return `/v1/chats/${encodeURIComponent(this.#chatId)}/events?after=${this.#lastSequence}&caps=approvals${wait}`;
  }

  async #followDirect(): Promise<void> {
    const stream = await this.#transport.openStream(this.#path(), this.#abortController.signal);
    this.#subscriber.onState({ state: 'live', mode: 'direct' });
    this.#retryDelayMs = EVENT_STREAM.firstRetryDelayMs;
    const reader = stream.getReader();
    const decoder = new TextDecoder();
    let bufferedText = '';

    for (;;) {
      const { value, done } = await reader.read();
      if (done) throw new Error('event stream closed');

      bufferedText += decoder.decode(value, { stream: true });
      const frames = bufferedText.split(FRAME_BOUNDARY);
      bufferedText = frames.pop() ?? '';

      for (const raw of frames.flatMap(frameData)) {
        // The Orchestrator left out what it had counted up to the old seq, so ask again from the start.
        if (this.#isRestarted(readOrchestratorEventEnvelope(raw)?.epoch)) return reader.cancel();

        this.#deliver(raw);
      }
    }
  }

  async #followByProxy(): Promise<void> {
    this.#subscriber.onState({ state: 'live', mode: 'proxy' });

    while (!this.#isStopped()) {
      const batch: EventBatch = await this.#transport.request<EventBatch>({
        method: 'GET',
        path: this.#path(EVENT_STREAM.longPollSeconds),
        timeoutMs: EVENT_STREAM.longPollTimeoutMs,
      });
      this.#retryDelayMs = EVENT_STREAM.firstRetryDelayMs;

      if (this.#isRestarted(batch.epoch)) {
        this.#reportGap(batch.epoch);
        continue;
      }

      if (batch.gap) this.#reportGap(batch.epoch);

      for (const event of batch.events) this.#deliver(event);
    }
  }

  /** True once for each restart of the Orchestrator. The next read then starts at its first event. */
  #isRestarted(epoch = ''): boolean {
    if (epoch === '' || epoch === this.#epoch) return false;

    const isFirst = this.#epoch === null;
    this.#epoch = epoch;
    if (isFirst) return false;

    this.#lastSequence = 0;
    return true;
  }

  /**
   * An event of a type this panel doesn't know still moves the cursor, but nothing reads it.
   * A read that was under way when the stream was stopped still ends, and its events belong to the stream after it.
   */
  #deliver(raw: unknown): void {
    if (this.#isStopped()) return;

    const envelope = readOrchestratorEventEnvelope(raw);
    if (envelope) this.#lastSequence = Math.max(this.#lastSequence, envelope.seq);

    const event = parseOrchestratorEvent(raw);
    if (event) this.#subscriber.onEvent(event);
  }

  #reportGap(epoch: string): void {
    if (this.#isStopped()) return;

    this.#subscriber.onEvent(
      orchestratorEvent({ seq: 0, epoch, ts: Date.now() }, { type: ORCHESTRATOR_EVENT.logGap, data: {} }),
    );
  }
}
