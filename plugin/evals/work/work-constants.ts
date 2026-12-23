/** Parts of a page or block that can change on their own. Status, priority and deadline have their own names. */
export const PART = {
  added: 'new',
  gone: 'gone',
  text: 'text',
  place: 'place',
  tags: 'tags',
  title: 'title',
} as const;

/** Added to the rules of every chat. Claude Code tells its model the real date, but these notes have their own today. */
export const DATE_INSTRUCTIONS =
  'The date at the start of each message is the right one, even if another date stands somewhere else.';

/** What the user says when the assistant only asks whether it should do what they asked for. */
export const GO_ON = 'Yes, please do it. Decide the details yourself.';
/** What they write on a question card when the task is about asking back: enough is known by then. */
export const ANSWER_LATER = 'I will tell you later. Stop here for now.';

/** What goes with a message about the page that is open in Logseq, as long as the user has not changed it. */
export const OPEN_PAGE = { source: 'main', metadata: true, text: false } as const;

/** The kind of task that is a question about the notes, so its answers get an "Answer:" line. */
export const QUESTION_KIND = 'find';
export const QUESTION_CARD = 'claude_AskUserQuestion';

/** How long one answer may take. */
export const WORK_TURN_TIMEOUT_MS = 600_000;

export const WORK_TEXT = {
  inTime: 'the answer ends within 10 minutes',
  tooLate: 'it was still at work, and was stopped',
  planLimit: 'Stopped, so that some of the plan is left for you. Go on later with --continue.',
  noResult: 'no result',
  passed: 'passed',
} as const;

export const WORK_ERROR = {
  nothingCame: 'nothing came from the model within 10 minutes',
  noTask: 'No task has this kind or id.',
  noSheet: 'There is no score sheet with this name in plugin/evals/baselines or plugin/evals/.runs/sheets.',
  noAttempt: 'This label has no such attempt. Say the label, the task and the attempt: sonnet handover 1',
  noSavedRuns: 'Nothing is saved under this label yet. Run the evals without --report first.',
  otherVersion:
    'The program, the notes or the tasks have changed since the saved attempts. Use another --label, or leave out --continue to start again.',
  notComplete: 'Not saved as a baseline: some attempts are missing. Go on with --continue --save.',
  partBaseline: 'A baseline needs every task: leave out --only and --weak-in.',
  label: '--label is a short name of letters, digits, dots and dashes',
  otherStart: 'The copy of the practice graph is not what the notes say. Delete plugin/evals/.graphs and try again.',
} as const;
