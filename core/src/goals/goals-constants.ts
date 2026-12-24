import { GOALS_PAGE } from '../contracts/goals.ts';
import type { GoalsText } from './goals-page.ts';

export const MORE_ON_PAGE = `(more on the page "${GOALS_PAGE}")`;
export const NO_GOALS: GoalsText = { text: '', sentUuids: [], hiddenCount: 0 };
