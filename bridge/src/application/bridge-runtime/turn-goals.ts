import { GOALS_PAGE, MAX_GOALS_CHARS } from '../../../../core/src/contracts/goals.ts';
import type { GoalsRequest, GoalsText } from '../../../../core/src/goals/goals-page.ts';
import { goalsSection } from '../../../../core/src/goals/goals-prompt.ts';
import type { ContentReview } from '../../approvals/content-review/index.ts';
import { ReviewAbortedError } from '../../approvals/content-review/index.ts';
import type { AuditLog } from '../../observability/audit-log/index.ts';
import type { TurnInfo } from '../../providers/provider-types.ts';

export type ReadGoals = (request: GoalsRequest) => Promise<GoalsText>;
export type TurnGoalsDependencies = { goals?: ReadGoals | undefined; audit: AuditLog; review: ContentReview };

const GOALS_TOOL = 'goals';
const REVIEWED_AS = `your page "${GOALS_PAGE}"`;
const NOT_READ = `“${GOALS_PAGE}” could not be read, so this answer does not know your goals.`;
/** Goals share the room set aside for memory, and leave most of it. */
const SHARE_OF_MEMORY = 3;

function roomFor({ memoryChars }: TurnInfo): number {
  return memoryChars === undefined
    ? MAX_GOALS_CHARS
    : Math.min(MAX_GOALS_CHARS, Math.floor(memoryChars / SHARE_OF_MEMORY));
}

/** The user's goals as this turn's model may see them, or nothing when the page says nothing. */
export async function goalsForTurn({ goals, audit, review }: TurnGoalsDependencies, turn: TurnInfo): Promise<string> {
  const maxChars = roomFor(turn);
  if (!goals || maxChars === 0) return '';

  const { chatId, turnId, locality } = turn;
  const view = await goals({ locality, maxChars }).catch(() => null);

  if (!view) {
    turn.notice?.(NOT_READ);
    return '';
  }

  if (view.text === '') return '';

  const reviewed = await review.reviewText(view.text, {
    ...{ chatId, turnId, preview: !!turn.preview, recipient: turn.providerId ?? locality, what: REVIEWED_AS },
  });
  if (reviewed.aborted) throw new ReviewAbortedError();

  if (!turn.preview) {
    const { sentUuids, hiddenCount } = view;
    await audit.record({ kind: 'tool', chatId, turnId, tool: GOALS_TOOL, locality, sentUuids, hiddenCount });
  }

  return goalsSection(reviewed.text);
}
