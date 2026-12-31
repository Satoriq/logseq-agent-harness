import { log } from '../../observability/orchestrator-logger/index.ts';
import {
  ORCHESTRATOR_EVENT,
  orchestratorEvent,
  eventBody,
  type OrchestratorEvent,
  type OrchestratorEventPayloads,
  type OrchestratorEventType,
} from '../../../../core/src/contracts/orchestrator-events.ts';
import type { RunningReply, SinceResult } from './types.ts';

export type { OrchestratorEvent, SinceResult } from './types.ts';

/**
 * Per-chat event log with sequence numbers. The SSE stream and the long-poll
 * fallback both read from it, so a client that reconnects with `after=<seq>`
 * misses nothing (as long as the events are still retained).
 */

const DEFAULT_MAX_EVENTS = 5_000;

export class EventLog {
  readonly epoch: string;
  readonly maxEvents: number;
  #events: OrchestratorEvent[] = [];
  #seq = 0;
  #listeners = new Set<(event: OrchestratorEvent) => void>();

  constructor(epoch: string, maxEvents = DEFAULT_MAX_EVENTS) {
    this.epoch = epoch;
    this.maxEvents = maxEvents;
  }

  get lastSeq(): number {
    return this.#seq;
  }

  append<Type extends OrchestratorEventType>(
    type: Type,
    data: OrchestratorEventPayloads[Type],
    turnId?: string,
  ): OrchestratorEvent {
    this.#seq += 1;
    const place = { seq: this.#seq, epoch: this.epoch, ts: Date.now(), ...(turnId === undefined ? {} : { turnId }) };
    const event = orchestratorEvent(place, eventBody(type, data));

    if (
      event.type === 'notice' &&
      event.data.code !== 'chat.notification' &&
      event.data.code &&
      !['context.graph_read', 'context.processing'].includes(event.data.code)
    ) {
      log.warn('Chat warning', { code: event.data.code });
    }

    this.#events.push(event);

    if (this.#events.length > this.maxEvents) {
      this.#events.splice(0, this.#events.length - this.maxEvents);
    }

    for (const listener of this.#listeners) {
      try {
        listener(event);
      } catch {
        // A broken subscriber must not break the log.
      }
    }

    return event;
  }

  since(after: number): SinceResult {
    const first = this.#events[0];
    const gap = first !== undefined && after < first.seq - 1;
    return { events: this.#events.filter((event) => event.seq > after), gap };
  }

  /** The turn that has started and not ended, with what its reply says so far. */
  runningReply(): RunningReply | null {
    const start = this.#events.findLastIndex(
      ({ type }) => type === ORCHESTRATOR_EVENT.turnStart || type === ORCHESTRATOR_EVENT.turnEnd,
    );
    const event = this.#events[start];
    if (event?.type !== ORCHESTRATOR_EVENT.turnStart || event.turnId === undefined) return null;

    const { turnId } = event;
    let text = '';
    let preview = '';

    for (const later of this.#events.slice(start)) {
      if (later.turnId !== turnId) continue;
      if (later.type === ORCHESTRATOR_EVENT.textDelta) text += later.data.text;
      if (later.type === ORCHESTRATOR_EVENT.textPreview) preview = later.data.text ? preview + later.data.text : '';
    }

    return { turnId, text, ...(preview ? { preview } : {}) };
  }

  subscribe(listener: (event: OrchestratorEvent) => void): () => void {
    this.#listeners.add(listener);

    return () => {
      this.#listeners.delete(listener);
    };
  }

  /** Resolves when an event with seq > after exists, the timeout passes, or the signal aborts. */
  waitForNew(after: number, timeoutMs: number, signal?: AbortSignal): Promise<void> {
    if (this.#seq > after) return Promise.resolve();

    return new Promise((resolve) => {
      let settled = false;

      const finish = (): void => {
        if (settled) return;

        settled = true;
        clearTimeout(timer);
        unsubscribe();
        signal?.removeEventListener('abort', finish);
        resolve();
      };

      const timer = setTimeout(finish, timeoutMs);
      const unsubscribe = this.subscribe((event) => {
        if (event.seq > after) finish();
      });
      signal?.addEventListener('abort', finish, { once: true });
    });
  }
}

/** One SSE frame. JSON.stringify never emits raw newlines, so a single data line is safe. */
export function sseFrame(event: OrchestratorEvent): string {
  return `id: ${event.seq}\ndata: ${JSON.stringify(event)}\n\n`;
}
