import { JOB_TAG } from '../../../../../core/src/jobs/task-jobs.ts';
import { plural } from '../../../../../core/src/shared/text-format.ts';
import { MS_PER_MINUTE, MS_PER_SECOND } from '../../../../../core/src/shared/units.ts';

/** The first word of an answer that leaves something for the user. */
export const NEEDS_USER = 'NEEDS_USER';

/** Runs of one task a day, in case something keeps setting it to Doing. */
export const MAX_TASK_RUNS_PER_DAY = 20;
/** Tasks that are done stay in the list for a while, with their chats. */
export const MAX_CLOSED_TASKS = 20;
/** The list looks for tagged tasks at most this often. In between, the panel reports each change. */
export const SCAN_EVERY_MS = 20 * MS_PER_SECOND;
/** A task changed this recently is reported by the panel, so looking for tasks leaves its status alone. */
export const REPORTED_SOON_MS = 2 * MS_PER_MINUTE;
export const MAX_TAGGED_TASKS = 500;
/** Subtasks are read this deep under the task. */
export const TASK_DEPTH = 20;
export const MAX_CHAT_TITLE_CHARS = 60;

export const UNNAMED_TASK = 'Task without a name';

export const TASK_NOTE = {
  /** Shown in the chat in place of the reminder below. */
  reminder: 'Some subtasks are still open.',
  noModel: (name: string) =>
    `Your default model (${name}) cannot run jobs now. Choose a Bridge model as the default model in Settings, then set the task to Doing again.`,
  hiddenSteps: (count: number) => `Your privacy rules hide ${count} ${plural(count, 'subtask')} from this model.`,
  openSteps: (count: number) => `${count} ${plural(count, 'subtask')} ${count === 1 ? 'is' : 'are'} still open.`,
  stopped: 'You stopped it.',
  forUser: 'Something is left for you.',
} as const;

export const TASK_ERROR = {
  fixed: `This job is a task with the tag #${JOB_TAG}. Change it in Logseq.`,
} as const;

const STEPS_PROMPT = `Its subtasks are part of the job. Go through the open ones in order. With the Logseq tool update_plan, which takes the id of each subtask, set each one to doing when you begin it, and to done as soon as it is finished, with a short note if there is a result to keep. If you can't finish one, set it to in-review with a note on what is missing. Leave subtasks that are Done or Canceled as they are.`;
const NO_STEPS_PROMPT = `It has no subtasks, so do it directly, without start_plan.`;

/** `outline`: the task with everything under it, as this model may see it. */
export function taskRequest(outline: string, stepCount: number): string {
  return `Do this task from the user's notes. The user wrote it, and set it to Doing to start you. Its text and the notes under it say what to do. Blocks with the tag #ai under it are answers from earlier runs, not requests.

<task>
${outline}
</task>

${stepCount > 0 ? STEPS_PROMPT : NO_STEPS_PROMPT}
Never set the status of the task itself: that happens when you finish.
If something is left that the user has to do or decide, begin your last message with ${NEEDS_USER} and say what it is.`;
}

/** Sent once, when a model stops with subtasks that it said nothing about. */
export function openStepsReminder(uuids: readonly string[]): string {
  return `These subtasks of the task are still open:
${uuids.map((uuid) => `- [id:${uuid}]`).join('\n')}

If you did one, set it to done with the Logseq tool update_plan. Do the others now, or set them to in-review with a note on what is missing. Then write your result again in full, because only your last message is saved.`;
}
