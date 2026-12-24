import type { RepeatRule } from '../../../../core/src/contracts/scheduled-jobs.ts';
import { JOBS_PAGE } from '../../../../core/src/contracts/scheduled-jobs.ts';
import type {
  ConditionTrial,
  JobPlace,
  JobRunState,
  JobSource,
  JobStart,
} from '../../../../core/src/contracts/scheduled-jobs.ts';
import type { ToolAutoApprove } from '../../../../core/src/contracts/tool.ts';
import type { ConditionScope, TriggerRule } from '../../../../core/src/jobs/trigger-rule.ts';
import { plural, truncate } from '../../../../core/src/shared/text-format.ts';

export const JOBS_CLASS = {
  dialog: 'lsai-jobs',
  list: 'lsai-jobs-list',
  job: 'lsai-job',
  head: 'lsai-job-head',
  name: 'lsai-job-name',
  state: 'lsai-job-state',
  buttons: 'lsai-job-buttons',
  runs: 'lsai-job-runs',
  run: 'lsai-job-run',
  runText: 'lsai-job-run-text',
  idea: 'lsai-job-idea',
  form: 'lsai-dialog-form',
  section: 'lsai-job-section',
  sectionTitle: 'lsai-job-section-title',
  inline: 'lsai-job-inline',
  code: 'lsai-input lsai-job-code',
  days: 'lsai-job-days',
  day: 'lsai-job-day',
  startLine: 'lsai-job-start-line',
  shortInput: 'lsai-input lsai-job-short',
  linkButton: 'lsai-linkbtn',
  primaryButton: 'lsai-primary',
  secondaryButton: 'lsai-btn2',
} as const;

export const JOBS_KEY = 'jobs';
export const INSTRUCTION_ROWS = 5;
export const WORDS_ROWS = 2;
export const CODE_ROWS = 4;
const TRIAL_EXAMPLE_CHARS = 60;
export const SHOWN_RUN_TIMES = 3;
/** Dates and times are written one way everywhere, as in the job's own sentence. */
export const JOBS_LOCALE = 'en-GB';

export const JOBS_TEXT = {
  title: 'Jobs',
  close: 'Close',
  about: `Work the AI does by itself: at a time, again and again, or when a note changes. Each job is a task on the page “${JOBS_PAGE}”. Close that task to pause the job, or change its Scheduled date to move the next run.`,
  onlyOpen: 'Jobs run only while Logseq is open, one at a time.',
  noBridge: 'Jobs run in the Bridge, which is not connected. Turn it on in Engine, then open this again.',
  loading: 'Reading your jobs…',
  failed: 'The Bridge did not answer. If it is an older version, restart it.',
  empty: 'You have no jobs yet. Start with an idea below, or with “New job”.',
  ideas: 'Ideas for new jobs',
  add: 'New job',
  addTitle: 'Set up a new job',
} as const;

export const JOB_BUTTON_TEXT = {
  title: 'Jobs',
  counted: (results: number, waiting: number) =>
    [
      'Jobs',
      waiting > 0 && `${waiting} ${waiting === 1 ? 'waits' : 'wait'} for you`,
      results > 0 && `${results} new ${plural(results, 'result')}`,
    ]
      .filter(Boolean)
      .join(' · '),
} as const;

export const JOB_ITEM_TEXT = {
  run: 'Run now',
  runTitle: 'Runs once now. The next planned run stays as it is.',
  runOnPage: (page: string) => `Tries the job on the page that is open: “${page}”`,
  runNoPage: 'This job works on a note. Open the page to try it on.',
  stop: 'Stop',
  stopTitle: 'Stops this run',
  pause: 'Pause',
  pauseTitle: 'The job stays, and does not start until you resume it',
  resume: 'Resume',
  resumeTitle: 'The job starts again at its next time',
  edit: 'Edit',
  editTitle: 'Change this job',
  more: 'More',
  moreTitle: (name: string) => `More for “${name}”`,
  openTask: 'Open its task in Logseq',
  copy: 'Make a copy',
  remove: 'Delete…',
  question: 'Delete this job? Its task, its answers and its chats stay.',
  keep: 'Keep',
  keepTitle: 'Keep this job',
  confirmRemove: 'Delete',
  confirmRemoveTitle: 'Delete this job for good',
  nextRun: (when: string) => `Next: ${when}`,
  waitsForNote: 'Waits for a note',
  paused: 'Paused',
  finished: 'Finished',
  asked: 'Starts in a moment',
  lastRun: (when: string) => `Last: ${when}`,
  earlierRuns: (count: number) => `${count} earlier ${plural(count, 'run')}`,
  openChat: 'Chat',
  openChatTitle: 'Opens the chat of this run',
  answerChat: 'Answer',
  answerChatTitle: 'Opens the chat with the change that waits for you',
  openNote: 'Note',
  openNoteTitle: 'Shows the answer in Logseq',
  changes: (count: number) => `${count} ${plural(count, 'change')}`,
} as const;

/** Tasks of the user with the tag #job. */
export const TASK_TEXT = {
  title: (tag: string) => `Your tasks with #${tag}`,
  about: (tag: string) =>
    `Add #${tag} to any task and it appears here. Set it to Doing and the AI starts on it in a new chat, with your default model and the permissions of @ai. Its subtasks are part of the job and need no tag.`,
  noModel: 'Your default model cannot do these tasks. Choose a Bridge model as the default in Settings.',
  queued: 'Waits for its turn',
  runTitle: 'Sets the task to Doing, and the AI starts on it',
  stopTitle: 'Stops the AI and sets the task back to Todo',
  open: 'Open task',
  openTitle: 'Shows the task in Logseq',
} as const;

export const RUN_LABEL: Readonly<Record<JobRunState, string>> = {
  working: 'Working…',
  waiting: 'Waits for you',
  done: 'Done',
  nothing: 'Nothing to report',
  skipped: 'Skipped',
  stopped: 'Stopped',
  failed: 'Failed',
};

export const TIME_TEXT = {
  today: (time: string) => `today at ${time}`,
  tomorrow: (time: string) => `tomorrow at ${time}`,
  yesterday: (time: string) => `yesterday at ${time}`,
  other: (day: string, time: string) => `${day} at ${time}`,
} as const;

export const JOB_FORM_TEXT = {
  newTitle: 'New job',
  editTitle: 'Change job',
  template: 'Start from an idea',
  templateHint: 'It fills in the form. Change what you like.',
  noTemplate: 'Empty job',
  unfinished: 'This is the job you did not save last time.',
  what: 'What to do',
  name: 'Name',
  namePlaceholder: 'For example: Morning brief',
  instructions: 'What the AI should do',
  instructionsPlaceholder:
    'Write it as you would in a chat. Nobody can answer questions while it runs, so say what matters.',
  when: 'When',
  start: 'Starts',
  repeat: 'Repeats',
  date: 'Date',
  time: 'Time',
  hours: 'Hours between runs',
  weeks: 'Every how many weeks',
  weeksHint: '1 is every week, 2 is every second week.',
  days: 'Days',
  monthDay: 'Day of the month',
  monthDayHint: 'A shorter month uses its last day.',
  words: 'In your own words',
  wordsPlaceholder: 'For example: when a page with #Project has more than 5 open tasks',
  changeWordsPlaceholder: 'For example: only on weekdays, and not in drafts',
  readWords: 'Write the condition',
  readWordsTitle: 'The model of this job writes it as code. You can read, try and change it before you save.',
  changeWords: 'Change the condition',
  changeWordsTitle: 'The model changes the code below as you say. The rest of it stays.',
  code: 'Condition',
  codeHint:
    'You can change this code. It sees only the changed note and its page, and answers yes or no. It cannot change, send or open anything.',
  codePlaceholder: 'has(note.tags, "Client") && note.status === "Done"',
  per: 'Asked about',
  tryCode: (page: string) => `Try it on “${page}”`,
  tryCodeTitle: 'Asks the condition about this page now. The job does not start.',
  tryNoPage: 'Open a page in Logseq to try it',
  trying: 'Trying it…',
  reading: 'Writing the condition…',
  readFailed: 'The model did not answer.',
  needsModel: 'Choose a model below first.',
  rule: 'Starts when',
  tag: 'Tag',
  taskTag: 'Only tasks with the tag',
  taskTagPlaceholder: 'Any task',
  status: 'Status',
  page: 'Page',
  assignee: 'Assigned to',
  wait: 'Wait, in minutes',
  waitEachChange: 'Counts from your last change. With 0 it starts after about a minute of quiet.',
  waitOnce: 'With 0 it starts at once.',
  ruleMissing: 'Say what to watch for.',
  startMissing: 'This time is not complete.',
  nextTimes: (times: readonly string[]) => `Next: ${times.join(', then ')}.`,
  noTimes: 'This time has passed.',
  how: 'How',
  model: 'Model',
  modelHint: 'It gets only notes that your privacy rules allow for it.',
  chooseModel: 'Choose',
  noModels: 'No Bridge model is ready. Browser-local models cannot run jobs.',
  effort: 'Effort',
  effortHint: 'More effort takes longer and uses more of your plan.',
  source: 'Reads first',
  sourceHint: 'It can still search your other notes.',
  sourcePage: 'Page to read first',
  project: 'Project',
  projectHint: 'Its instructions and notes are used.',
  noProject: 'None',
  allow: 'What it may do',
  permission: 'Change notes',
  permissionHint: 'Off: it only reads. The answer itself is still saved.',
  place: 'Answer goes',
  web: 'Web search',
  webHint: 'Keep it off unless the job needs it. A web page can try to mislead a model that nobody is watching.',
  webWithChanges:
    'This job may search the web and change notes without asking. A web page could trick it into a wrong change. Set the changes to Ask, or turn web search off.',
  more: 'More settings',
  runsMissed: 'Catch up',
  runsMissedHint: 'When Logseq was closed at the time, run once it is open again.',
  onlyAfterChanges: 'Only if something is new',
  onlyAfterChangesHint: 'Skips the run when no note changed since the last one.',
  maxPerDay: 'Most runs a day',
  maxPerDayHint: 'Protects your plan if something starts the job too often.',
  cancel: 'Cancel',
  cancelTitle: 'Back to your jobs without saving',
  save: 'Save',
  saveTitle: 'Save the changes',
  create: 'Create job',
  createTitle: 'Save the job and turn it on',
  saving: 'Saving…',
} as const;

export const START_CHOICE: Readonly<Record<JobStart['on'], string>> = {
  once: 'Once',
  repeat: 'Again and again',
  change: 'When a note changes',
};

export const UNIT_CHOICE: Readonly<Record<RepeatRule['unit'], string>> = {
  hours: 'Every few hours',
  weeks: 'On days of the week',
  months: 'Once a month',
};

export const RULE_CHOICE: Readonly<Record<TriggerRule['on'], string>> = {
  tag: 'A note gets a tag',
  status: 'A task gets a status',
  page: 'A page changes',
  journal: 'You start today’s journal',
  assigned: 'A task is assigned',
  code: 'Your own condition is true',
};

export const SCOPE_CHOICE: Readonly<Record<ConditionScope, string>> = {
  note: 'Each note you change',
  page: 'Each page you write on',
};

export function trialText({ checked, count, examples }: ConditionTrial, per: ConditionScope): string {
  if (per === 'page') return count > 0 ? 'Yes, it holds for this page now.' : 'No, it does not hold for this page now.';
  if (count === 0) return `It holds for none of the ${checked} ${plural(checked, 'note')} on this page.`;

  const named = examples.map((example) => `“${truncate(example, TRIAL_EXAMPLE_CHARS)}”`).join(', ');
  return `It holds for ${count} of ${checked} ${plural(checked, 'note')} on this page: ${named}${count > examples.length ? ' and others' : ''}.`;
}

export const ASK_FOR_ALL = { writes: false, edits: false, deletes: false } as const satisfies ToolAutoApprove;

/** Only for this job. What chats and connected apps may do is set elsewhere. */
export const ALLOW_RULES = [
  { kind: 'writes', label: 'Add', hint: 'New notes, tasks and pages.' },
  { kind: 'edits', label: 'Edit', hint: 'Text and task fields of notes. Moving and renaming always ask.' },
  { kind: 'deletes', label: 'Delete', hint: 'Notes and pages.' },
] as const satisfies readonly { kind: keyof ToolAutoApprove; label: string; hint: string }[];

export const ALLOW_CHOICE = { ask: 'Ask me', allow: 'Allow' } as const;

export const PLACE_CHOICE: Readonly<Record<JobPlace, string>> = {
  task: 'Under the job’s task',
  note: 'Under the note that started it',
  journal: 'In today’s journal',
  chat: 'Only in a chat',
};

export const SOURCE_CHOICE: Readonly<Record<JobSource['from'], string>> = {
  nothing: 'Nothing',
  journal: 'Today’s journal',
  page: 'A page',
};

export const TASK_STATUSES = ['Backlog', 'Todo', 'Doing', 'In Review', 'Done', 'Canceled'] as const;

/** Days count from Sunday, which is 0. */
export const WORK_DAYS = [1, 2, 3, 4, 5] as const;
export const EVERY_DAY = [0, 1, 2, 3, 4, 5, 6] as const;
export const FRIDAY = 5;

/** The week starts on Monday. `day` counts from Sunday. */
export const WEEK = [
  { day: 1, short: 'Mo', name: 'Monday' },
  { day: 2, short: 'Tu', name: 'Tuesday' },
  { day: 3, short: 'We', name: 'Wednesday' },
  { day: 4, short: 'Th', name: 'Thursday' },
  { day: 5, short: 'Fr', name: 'Friday' },
  { day: 6, short: 'Sa', name: 'Saturday' },
  { day: 0, short: 'Su', name: 'Sunday' },
] as const;
