export type ChatSuggestion = { label: string; prompt: string };

/** Suggestions only fill the box; nothing is sent until you press Send. */
export const EMPTY_CHAT_SUGGESTIONS: readonly ChatSuggestion[] = [
  {
    label: 'Morning review',
    prompt:
      'Give me a morning review of all blocks created yesterday across my graph. Use list_yesterday_blocks and follow every next offset. ' +
      'Group related notes by topic, with short bullets and links to the original pages. Highlight decisions and open questions where relevant. ' +
      'Keep it quick to skim. If there are no new blocks or coverage is incomplete, say so. Leave my notes unchanged.',
  },
  { label: 'Summarize this page', prompt: 'Summarize the current page and list the key points.' },
  {
    label: 'Find related notes',
    prompt: 'Find notes related to the current page and explain the strongest connections.',
  },
  { label: 'Turn this into tasks', prompt: 'Suggest actionable tasks based on the current page.' },
];

/** A suggestion that can do one of two things. The verb in front of `rest` switches between them. */
export type SwitchSuggestion = { rest: string; choices: readonly [VerbChoice, VerbChoice] };
type VerbChoice = { verb: string; about: string; prompt: string };

const FIND_PLACES =
  'For each note: understand what it is about, search my graph for the existing page that fits best, read that page, ' +
  'and choose the right place on it: the heading or block the note belongs under. ';
const DO_NOT_GUESS =
  'Do not guess: when no page clearly fits, leave the note out and list it in your answer with the reason.';

/** Offered on a journal day only. */
export const RELATED_PAGE_SUGGESTION: SwitchSuggestion = {
  rest: 'notes to related page',
  choices: [
    {
      verb: 'Copy',
      about: 'Each note shows on the page where it belongs, and stays in the journal too',
      prompt:
        `Go through every note of this journal day and link each one from the page where it belongs. ${FIND_PLACES}` +
        'Then propose all links on one card with link_notes. Leave the journal unchanged. ' +
        `Skip notes that say too little, and notes that are linked from there already. ${DO_NOT_GUESS}`,
    },
    {
      verb: 'Move',
      about: 'Each note goes to the page where it belongs, and leaves the journal',
      prompt:
        `Go through every note of this journal day and move each one to the page where it belongs. ${FIND_PLACES}` +
        'Then propose all moves on one card with move_blocks. A note takes everything under it along, so move only its top block. ' +
        `Do not change any text. Leave notes that say too little, and anything that only makes sense on this day, in the journal. ${DO_NOT_GUESS}`,
    },
  ],
};
