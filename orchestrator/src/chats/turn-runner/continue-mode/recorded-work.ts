import { ORCHESTRATOR_EVENT } from '../../../../../core/src/contracts/orchestrator-events.ts';
import type { OrchestratorEvent } from '../../../../../core/src/contracts/orchestrator-events.ts';
import { BANNED_WORDS_TOOL } from '../../../../../core/src/approvals/content-review-constants.ts';
import type { ApprovalOutcome } from '../../../../../core/src/contracts/approval.ts';

type Counts = Record<string, Record<string, number>>;

/** What the Orchestrator saw happen: names of tools and how often. It holds no title and no note text. */
export type RecordedWork = { calls: Counts; changes: Counts };

const CHANGE_WORD: Record<ApprovalOutcome, string> = {
  applied: 'applied',
  failed: 'failed',
  rejected: 'declined',
  aborted: 'declined',
};

function withOneMore(counts: Counts, tool: string | undefined, word: string): Counts {
  if (tool === undefined) return counts;

  const known = counts[tool] ?? {};
  return { ...counts, [tool]: { ...known, [word]: (known[word] ?? 0) + 1 } };
}

/**
 * Facts for the completion check that the model can't make up. Each provider gets its own, because the other one's
 * work is part of the chat context that the user may not have passed on.
 */
export class WorkRecorder {
  readonly #tools = new Map<string, string>();
  readonly #work = new Map<string, RecordedWork>();
  #providerId: string;

  constructor(providerId: string) {
    this.#providerId = providerId;
  }

  startAttempt(providerId: string): void {
    this.#providerId = providerId;
  }

  of(providerId: string): RecordedWork {
    const known = this.#work.get(providerId);
    if (known) return known;

    const work = { calls: {}, changes: {} };
    this.#work.set(providerId, work);
    return work;
  }

  receive(event: OrchestratorEvent): void {
    const work = this.of(this.#providerId);

    if (event.type === ORCHESTRATOR_EVENT.toolStart) this.#tools.set(event.data.callId, event.data.name);

    if (event.type === ORCHESTRATOR_EVENT.approvalRequest && event.data.tool !== BANNED_WORDS_TOOL) {
      this.#tools.set(event.data.id, event.data.tool);
    }

    if (event.type === ORCHESTRATOR_EVENT.toolEnd) {
      const { callId, ok } = event.data;
      work.calls = withOneMore(work.calls, this.#tools.get(callId), ok ? 'succeeded' : 'failed');
    }

    if (event.type === ORCHESTRATOR_EVENT.approvalResolved) {
      const { id, outcome } = event.data;
      work.changes = withOneMore(work.changes, this.#tools.get(id), CHANGE_WORD[outcome]);
    }
  }
}
