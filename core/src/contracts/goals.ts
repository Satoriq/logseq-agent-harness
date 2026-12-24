/** The Logseq page where the user writes what they want, for the AI to read before each task. */
export const GOALS_PAGE = 'AI Goals';

/** About 750 tokens. The rest of a longer page is left out, and the model is told so. */
export const MAX_GOALS_CHARS = 3_000;
/** Browser models have little room. */
export const MAX_LOCAL_GOALS_CHARS = 1_000;

export function isGoalsPage(title: string): boolean {
  return title.toLowerCase() === GOALS_PAGE.toLowerCase();
}

/** A new page starts with these. One with nothing under it says nothing, so it is not sent. */
export const GOALS_HEADINGS = ['Mission', 'Goals', 'What I believe', 'Not now'] as const;
