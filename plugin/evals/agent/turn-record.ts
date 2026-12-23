import { KRAKEN_STEP } from '../../../bridge/src/chats/kraken/kraken-constants.ts';
import { BRIDGE_EVENT } from '../../../core/src/contracts/bridge-events.ts';
import type { BridgeEvent } from '../../../core/src/contracts/bridge-events.ts';
import { MS_PER_SECOND } from '../../../core/src/shared/units.ts';
import { AGENT_ERROR } from './agent-constants.ts';
import type { AgentStep } from './agent-scores.ts';

const GOOD_END = 'end';

type StepStart = { callId: string; name: string; label?: string };
type StepEnd = { callId: string; ok: boolean; summary?: string };
type TurnEnd = { stopReason?: string; elapsedMs?: number; usage?: Record<string, number> };

/** Follows one turn as the panel does, and keeps what the scores need. */
export class TurnRecord {
  reply = '';
  error: string | null = null;
  seconds = 0;
  usage: Record<string, number> = {};
  readonly steps: AgentStep[] = [];
  readonly writes: string[] = [];
  readonly done: Promise<void>;
  readonly #finish: () => void;
  readonly #openSteps = new Map<string, { step: AgentStep; startedAt: number }>();
  #isKrakenOut = false;

  constructor() {
    const { promise, resolve } = Promise.withResolvers<void>();
    this.done = promise;
    this.#finish = resolve;
  }

  add(event: BridgeEvent): void {
    if (event.type === BRIDGE_EVENT.textDelta) this.reply += event.data.text;
    else if (event.type === BRIDGE_EVENT.toolStart) this.#startStep(event.data, event.ts);
    else if (event.type === BRIDGE_EVENT.toolEnd) this.#endStep(event.data, event.ts);
    else if (event.type === BRIDGE_EVENT.error) this.error = event.data.message ?? AGENT_ERROR.unknown;
    else if (event.type === BRIDGE_EVENT.turnEnd) this.#end(event.data);
  }

  /** Adds what the user could read next to the answer, such as a question on a card. */
  addWords(text: string): void {
    this.reply += `\n\n${text}`;
  }

  #startStep({ callId, name, label = name }: StepStart, startedAt: number): void {
    if (name === KRAKEN_STEP) {
      this.#isKrakenOut = true;
      return;
    }

    const step = { tool: name, label, isOk: true, byKraken: this.#isKrakenOut, ms: 0 };
    this.#openSteps.set(callId, { step, startedAt });
    this.steps.push(step);
  }

  #endStep({ callId, ok, summary }: StepEnd, endedAt: number): void {
    if (callId === KRAKEN_STEP) {
      this.#isKrakenOut = false;
      // The answer would go on without the report, and would then say nothing about Kraken.
      if (!ok) this.error = `${AGENT_ERROR.krakenFailed} (${summary})`;
    }

    const open = this.#openSteps.get(callId);
    if (open) Object.assign(open.step, { isOk: ok, ms: endedAt - open.startedAt });
  }

  #end({ stopReason = GOOD_END, elapsedMs = 0, usage = {} }: TurnEnd): void {
    if (stopReason !== GOOD_END) this.error ??= stopReason;

    this.seconds = Math.round(elapsedMs / MS_PER_SECOND);
    this.usage = usage;
    this.#finish();
  }
}
