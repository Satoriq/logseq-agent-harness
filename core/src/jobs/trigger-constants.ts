export const MAX_TRIGGER_NAME_CHARS = 200;
export const MAX_TRIGGER_ABOUT_CHARS = 300;
/** What the user types about when a job starts. */
export const MAX_TRIGGER_WORDS_CHARS = 1_000;
export const MAX_TRIGGER_REASON_CHARS = 300;

export const TRIGGER_TEXT = {
  tag: (tag: string) => `When a note gets the tag #${tag}.`,
  status: (status: string, tag?: string) =>
    `When a task${tag === undefined ? '' : ` with the tag #${tag}`} becomes ${status}.`,
  page: (page: string) => `When something changes on the page “${page}”.`,
  journal: "When you first write in today's journal.",
  assigned: (to: string) => `When a task is assigned to “${to}”.`,
  code: { note: 'When your condition holds for a note.', page: 'When your condition holds for a page.' },
  notUnderstood: "I couldn't turn that into a trigger. Say which notes to watch, and what has to be true for them.",
} as const;
