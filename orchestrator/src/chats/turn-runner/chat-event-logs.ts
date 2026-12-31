import { log } from '../../observability/orchestrator-logger/index.ts';
import type { TurnTraceRecorder } from '../../observability/turn-traces/index.ts';
import { EventLog } from '../chat-event-log/index.ts';
import type { ChatStore } from '../chat-store/index.ts';

/** Events that make up the visible work receipt. The reply is already in the message transcript. */
const DURABLE_ACTIVITY_TYPES = new Set([
  'turn.start',
  'turn.end',
  'thinking.delta',
  'tool.start',
  'tool.end',
  'approval.request',
  'approval.applying',
  'approval.progress',
  'approval.resolved',
  'turn.timeout.warning',
  'turn.timeout.continued',
  'rag.context',
  'turn.trace',
  'notice',
  'error',
]);

type ChatEventLogOptions = {
  epoch: string;
  store: Pick<ChatStore, 'appendActivity'>;
  /** Active traces receive events from the shared per-chat event log. */
  recorderOf: (turnId: string) => TurnTraceRecorder | undefined;
};

/** One event log per chat, made when it is first needed. */
export class ChatEventLogs {
  readonly #options: ChatEventLogOptions;
  readonly #logs = new Map<string, EventLog>();

  constructor(options: ChatEventLogOptions) {
    this.#options = options;
  }

  get(chatId: string): EventLog {
    const known = this.#logs.get(chatId);
    if (known) return known;

    const eventLog = this.#create(chatId);
    this.#logs.set(chatId, eventLog);
    return eventLog;
  }

  forget(chatId: string): void {
    this.#logs.delete(chatId);
  }

  #create(chatId: string): EventLog {
    const { epoch, store, recorderOf } = this.#options;
    const eventLog = new EventLog(epoch);
    // EventLog is intentionally in-memory for low-latency reconnects. Keep only the visible
    // receipt alongside the chat too, so closing Logseq does not erase what the agent did.
    eventLog.subscribe((event) => {
      if (event.turnId) recorderOf(event.turnId)?.observe(event);
      if (!DURABLE_ACTIVITY_TYPES.has(event.type)) return;

      void store.appendActivity(chatId, event).catch(() => {
        // A failed receipt must not interrupt a reply or make a provider retry its tool call.
        log.error('could not store chat activity');
      });
    });
    return eventLog;
  }
}
