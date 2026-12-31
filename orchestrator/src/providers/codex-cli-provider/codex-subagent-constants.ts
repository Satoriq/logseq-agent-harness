import { objectInput } from '../../../../core/src/tools/input-schema.ts';
import { toMilliseconds } from '../../../../core/src/shared/units.ts';

/** The Orchestrator tool that starts a subagent. Codex's own subagents are off: their tools can't be limited. */
export const SUBAGENT_TOOL = 'ask_logseq_assistant';

export const SUBAGENT_LABEL = 'Ask Logseq subagent';

const MAX_TASK_CHARS = 16_000;

/** Below TOOL_TIMEOUT_SECONDS, so Codex still hears how it ended. */
export const SUBAGENT_LIMIT_MS = toMilliseconds({ minutes: 50 });

export const SUBAGENT_TOOL_DEFINITION = {
  name: SUBAGENT_TOOL,
  description:
    'Start a subagent on one task in the notes and wait for its report. It takes minutes. One at a time; each starts anew and remembers nothing.',
  inputSchema: objectInput(
    {
      task: {
        type: 'string',
        minLength: 1,
        maxLength: MAX_TASK_CHARS,
        description: 'The complete task, clear on its own',
      },
    },
    ['task'],
  ),
};

export const SUBAGENT_TEXT = {
  noTask: 'Nothing was started: write the task in `task`.',
  longTask: `Nothing was started: a task can have up to ${MAX_TASK_CHARS} characters.`,
  busy: 'Nothing was started: another subagent is still working. Wait for its report first.',
  stopped: 'The subagent was stopped before it could report. Changes it already made remain.',
  noReport: 'The subagent ended without a report. Changes it already made remain.',
  unknownReason: 'no reason given',
  failed: 'The subagent failed. The user sees why. Changes it already made remain.',
  failedNotice: (reason: string) => `The Logseq subagent failed: ${reason}`,
} as const;

export function isTaskTooLong(task: string): boolean {
  return task.length > MAX_TASK_CHARS;
}
