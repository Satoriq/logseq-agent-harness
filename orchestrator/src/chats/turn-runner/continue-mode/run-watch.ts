import { ORCHESTRATOR_EVENT } from '../../../../../core/src/contracts/orchestrator-events.ts';
import type { OrchestratorEvent } from '../../../../../core/src/contracts/orchestrator-events.ts';
import type { ApprovalOutcome } from '../../../../../core/src/contracts/approval.ts';
import { BANNED_WORDS_TOOL } from '../../../../../core/src/approvals/content-review-constants.ts';
import type { RunningTurn } from '../types.ts';
import { CONTINUE_RUN_TEXT as TEXT } from './continue-constants.ts';
import { WorkRecorder } from './recorded-work.ts';

/** The user said no. A change that only failed is for the model to put right, and for the check to notice. */
const DECLINED: ReadonlySet<ApprovalOutcome> = new Set(['rejected', 'aborted']);

/** Follows the events of one run: what was done, which cards wait and whether the user declined one. */
export class RunWatch {
  readonly recorder: WorkRecorder;
  readonly #turn: RunningTurn;
  readonly #pending = new Set<string>();
  /** Cards about banned words. A "Deny" there keeps text from a model and declines no change. */
  readonly #textCards = new Set<string>();
  readonly #unsubscribe: () => void;
  #isDeclined = false;

  constructor(turn: RunningTurn) {
    this.#turn = turn;
    this.recorder = new WorkRecorder(turn.provider.id);
    this.#unsubscribe = turn.events.subscribe((event) => {
      if (event.turnId === turn.turnId) this.#receive(event);
    });
  }

  get isDeclined(): boolean {
    return this.#isDeclined;
  }

  stop(): void {
    this.#unsubscribe();
  }

  #receive(event: OrchestratorEvent): void {
    this.recorder.receive(event);

    if (event.type === ORCHESTRATOR_EVENT.approvalRequest) {
      this.#pending.add(event.data.id);
      if (event.data.tool === BANNED_WORDS_TOOL) this.#textCards.add(event.data.id);

      this.#reportCards();
    }

    if (event.type === ORCHESTRATOR_EVENT.approvalResolved) {
      this.#pending.delete(event.data.id);
      if (DECLINED.has(event.data.outcome) && !this.#textCards.has(event.data.id)) this.#isDeclined = true;

      this.#reportCards();
    }
  }

  #reportCards(): void {
    const { report } = this.#turn.active;
    if (this.#pending.size === 0) return report?.({ state: 'running', summary: TEXT.approvalReceived });

    const hasTextCard = [...this.#pending].some((id) => this.#textCards.has(id));
    report?.({ state: hasTextCard ? 'error' : 'warning', summary: TEXT.approvalNeeded });
  }
}
