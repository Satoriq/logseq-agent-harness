/** The system prompts the user can choose from, from thinking along the most to the least. The first is the default. */
export const SYSTEM_PROMPT_IDS = ['companion', 'companion-and-tasks', 'tasks'] as const;
export type SystemPromptId = (typeof SYSTEM_PROMPT_IDS)[number];
export const DEFAULT_SYSTEM_PROMPT: SystemPromptId = 'companion';

export const SYSTEM_PROMPT_NAMES: Readonly<Record<SystemPromptId, string>> = {
  companion: 'Thinking companion',
  'companion-and-tasks': 'Thinking companion + task assistant',
  tasks: 'Task assistant',
};

/** Null when the value names no prompt. */
export function parseSystemPromptId(value: unknown): SystemPromptId | null {
  return SYSTEM_PROMPT_IDS.find((id) => id === value) ?? null;
}
