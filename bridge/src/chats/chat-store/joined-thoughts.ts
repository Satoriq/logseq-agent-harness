import { BRIDGE_EVENT } from '../../../../core/src/contracts/bridge-events.ts';
import type { BridgeEvent, BridgeEventOf } from '../../../../core/src/contracts/bridge-events.ts';

type ThoughtEvent = BridgeEventOf<typeof BRIDGE_EVENT.thinkingDelta>;

/**
 * A thought arrives a few words at a time. Its pieces wait here until the chat's next activity, so that the
 * activity file gets one line for each thought.
 */
export class JoinedThoughts {
  readonly #waiting = new Map<string, ThoughtEvent>();

  /** What to write now, in order. A piece of a thought waits. */
  add(chatId: string, event: BridgeEvent): BridgeEvent[] {
    if (event.type !== BRIDGE_EVENT.thinkingDelta) return [...this.take(chatId), event];

    const waiting = this.#waiting.get(chatId);

    if (!waiting || waiting.turnId !== event.turnId) {
      const finished = this.take(chatId);
      this.#waiting.set(chatId, event);
      return finished;
    }

    // It keeps the place of its newest piece: a panel that loads the chat goes on after that one.
    const text = `${waiting.data.text}${event.data.text}`;
    this.#waiting.set(chatId, { ...event, data: { text } });
    return [];
  }

  /** The thought that still waits, if there is one. It is not kept here any more. */
  take(chatId: string): BridgeEvent[] {
    const waiting = this.#waiting.get(chatId);
    this.#waiting.delete(chatId);
    return waiting && waiting.data.text.trim() !== '' ? [waiting] : [];
  }
}
