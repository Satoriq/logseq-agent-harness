import { objectInput } from '../../../../core/src/tools/input-schema.ts';

export const MAX_ACTION_TEXT_CHARS = 16_000;
export const MAX_POPUP_CHARS = 300;
/** Seconds Claude may wait before a one-time follow-up prompt. */
export const WAKEUP_SECONDS = { min: 60, max: 3_600 };
const SCHEDULE_RULES =
  'The user approves it first. It runs without web search, and ends when the Orchestrator restarts or the graph changes.';

const textInput = (description: string) =>
  objectInput({ text: { type: 'string', minLength: 1, maxLength: MAX_ACTION_TEXT_CHARS, description } }, ['text']);

const PROMPT_TEXT = {
  type: 'string',
  minLength: 1,
  maxLength: MAX_ACTION_TEXT_CHARS,
  description: 'What you are asked then, clear on its own',
};

const definitions = [
  [
    'PushNotification',
    'Show a short popup in Logseq, for example when long work is finished. It goes nowhere else.',
    textInput(`One line, up to ${MAX_POPUP_CHARS} characters`),
  ],
  [
    'AskUserQuestion',
    'Ask the user one question that yes or no answers, and wait for it. Ask everything else in the chat, and end your turn.',
    textInput('The question'),
  ],
  ['EnterPlanMode', 'Start to plan: until the user approves the plan, only tools that read work.', objectInput({})],
  [
    'ExitPlanMode',
    'Show the user your plan and wait for their answer. Changes to notes still get their own approval afterwards.',
    textInput('The plan, in Markdown'),
  ],
  [
    'Artifact',
    'Show a longer document in the chat, under a heading of its own. Drawings go in a fenced svg or mermaid block. Nothing is uploaded.',
    textInput('The document, in Markdown'),
  ],
  [
    'ReportFindings',
    'Show what you found in the chat, under a heading of its own.',
    textInput('The findings, in Markdown'),
  ],
  [
    'CronCreate',
    `Have a prompt sent to you in this chat at certain times. ${SCHEDULE_RULES} For anything that should last, tell the user about Jobs instead.`,
    objectInput(
      {
        text: PROMPT_TEXT,
        cron: {
          type: 'string',
          description: 'Five numeric fields in local time: minute, hour, day of the month, month, weekday',
        },
        repeat: { type: 'boolean', description: 'Every time, not only the next one (default false)' },
      },
      ['text', 'cron'],
    ),
  ],
  ['CronList', 'List the prompts that are scheduled in this chat.', objectInput({})],
  [
    'CronDelete',
    'Cancel a scheduled prompt.',
    objectInput({ id: { type: 'string', description: 'Its id, from CronList' } }, ['id']),
  ],
  [
    'ScheduleWakeup',
    `Have one prompt sent to you in this chat a little later. ${SCHEDULE_RULES}`,
    objectInput(
      {
        text: PROMPT_TEXT,
        seconds: {
          type: 'integer',
          minimum: WAKEUP_SECONDS.min,
          maximum: WAKEUP_SECONDS.max,
          description: 'How long to wait',
        },
      },
      ['text', 'seconds'],
    ),
  ],
] as const;
export const CHAT_ACTIONS = definitions.map(([name, description, inputSchema]) => ({ name, description, inputSchema }));

/** What Claude is told after the user has seen the card. A "no" to a question is an answer, not a stop. */
export const CARD_ANSWER = {
  yes: 'Yes',
  no: 'No',
  planRefused: 'The user did not approve this plan. Change nothing. Ask what should be different.',
  notScheduled: 'The user did not approve it, so nothing is scheduled.',
} as const;

export const APPROVAL_TARGET = 'Claude · this chat';
export const APPROVAL_TITLES = {
  schedule: 'Schedule this Claude prompt?',
  plan: 'Approve this plan?',
  question: 'Question from Claude',
} as const;
export const SCHEDULE_WARNING =
  'Runs use your Claude account with web off. Schedules end on Orchestrator restart or graph change.';
