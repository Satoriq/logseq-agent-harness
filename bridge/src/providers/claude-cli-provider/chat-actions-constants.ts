import { objectInput } from '../../../../core/src/tools/input-schema.ts';

export const MAX_ACTION_TEXT_CHARS = 16_000;
export const MAX_POPUP_CHARS = 300;
/** Seconds Claude may wait before a one-time follow-up prompt. */
export const WAKEUP_SECONDS = { min: 60, max: 3_600 };

const text = { type: 'string', minLength: 1, maxLength: MAX_ACTION_TEXT_CHARS };
const definitions = [
  ['PushNotification', 'Display a short local Logseq popup. No external delivery.', objectInput({ text }, ['text'])],
  [
    'AskUserQuestion',
    'Ask a yes/no question in Logseq. For free text, ask in chat and end the turn.',
    objectInput({ text }, ['text']),
  ],
  ['EnterPlanMode', 'Start read-only planning for this turn.', objectInput({})],
  [
    'ExitPlanMode',
    'Submit your plan for explicit approval. Graph edits still require normal permissions.',
    objectInput({ text }, ['text']),
  ],
  [
    'Artifact',
    'Render a local Markdown artifact in the chat. Use fenced SVG or Mermaid for diagrams. No uploads.',
    objectInput({ text }, ['text']),
  ],
  ['ReportFindings', 'Present findings as Markdown in the chat.', objectInput({ text }, ['text'])],
  [
    'CronCreate',
    'Schedule a prompt in this chat with five numeric cron fields in local time. Ends on bridge restart or graph change.',
    objectInput({ text, cron: { type: 'string' }, repeat: { type: 'boolean' } }, ['text', 'cron']),
  ],
  ['CronList', 'List this session’s scheduled prompts.', objectInput({})],
  ['CronDelete', 'Cancel a scheduled prompt or wakeup by ID.', objectInput({ id: { type: 'string' } }, ['id'])],
  [
    'ScheduleWakeup',
    `Schedule a one-time follow-up prompt in this chat after ${WAKEUP_SECONDS.min}–${WAKEUP_SECONDS.max} seconds.`,
    objectInput({ text, seconds: { type: 'integer', minimum: WAKEUP_SECONDS.min, maximum: WAKEUP_SECONDS.max } }, [
      'text',
      'seconds',
    ]),
  ],
] as const;
export const CHAT_ACTIONS = definitions.map(([name, description, inputSchema]) => ({ name, description, inputSchema }));

export const APPROVAL_TARGET = 'Claude · this chat';
export const APPROVAL_TITLES = {
  schedule: 'Schedule this Claude prompt?',
  plan: 'Approve this plan?',
  question: 'Question from Claude',
} as const;
export const SCHEDULE_WARNING =
  'Runs use your Claude account with web off. Schedules end on Bridge restart or graph change.';
