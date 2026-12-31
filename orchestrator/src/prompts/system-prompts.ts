import { readFile } from 'node:fs/promises';
import type { SystemPromptId } from '../../../core/src/contracts/system-prompts.ts';

const PROMPTS_FOLDER = new URL('../../prompts/', import.meta.url);
const PARAGRAPH_BREAK = '\n\n';

/** The default prompt's "Thinking together:" and everything under it, up to the next heading. */
const THINKING_SECTION = /^Thinking together:\n[\s\S]*?(?=^[A-Z][^\n]*:\n)/mu;

/**
 * The default prompt as another mode words it. `mode` holds an opening paragraph and the sections that take the
 * place of "Thinking together". Everything else, from finding notes to Safety, is the same text in every mode.
 */
export function promptForMode(defaultPrompt: string, mode: string): string {
  const [opening = '', ...sections] = mode.trim().split(PARAGRAPH_BREAK);
  const rest = defaultPrompt.slice(defaultPrompt.indexOf(PARAGRAPH_BREAK));
  if (sections.length === 0 || !THINKING_SECTION.test(rest)) throw new Error('A system prompt lacks its sections');

  const ownSections = sections.join(PARAGRAPH_BREAK) + PARAGRAPH_BREAK;
  return opening + rest.replace(THINKING_SECTION, () => ownSections);
}

const readPromptFile = (name: string): Promise<string> => readFile(new URL(name, PROMPTS_FOLDER), 'utf8');

/** The prompts that came with this version. */
export async function loadSystemPrompts(): Promise<Record<SystemPromptId, string>> {
  const [companion, companionAndTasks, tasks] = await Promise.all([
    readPromptFile('orchestrator-system-prompt.md'),
    readPromptFile('companion-and-tasks-mode.md'),
    readPromptFile('task-assistant-mode.md'),
  ]);
  return {
    companion,
    'companion-and-tasks': promptForMode(companion, companionAndTasks),
    tasks: promptForMode(companion, tasks),
  };
}
