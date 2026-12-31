import { readFile, stat, unlink } from 'node:fs/promises';
import {
  cleanUserInstructions,
  MAX_USER_INSTRUCTION_CHARS,
  systemPromptWithUserInstructions,
  UserInstructionsError,
} from '../../../core/src/prompts/user-instructions.ts';
import { cleanSystemRules, MAX_SYSTEM_RULES_CHARS } from '../../../core/src/prompts/rule-overrides.ts';
import type { SystemPromptId } from '../../../core/src/contracts/system-prompts.ts';
import { writeFileAtomic } from '../configuration/orchestrator-configuration/index.ts';
import { NO_INSTRUCTIONS } from './custom-instructions-constants.ts';
import { withoutProjectRules } from './project-rules.ts';

/**
 * Your own instructions for the AI ("custom instructions"), edited in the panel.
 *
 * Stored in <data>/instructions.md (mode 0600), outside the repo and outside Logseq, so
 * each person on each Mac account has their own. They're added to the end of the built-in
 * system prompt on every turn. The built-in rules on privacy, approvals and treating notes
 * as data stay first and win; those are also enforced in code, whatever the prompt says.
 *
 * There are three system prompts, and the user picks one in the plugin settings. Each can be edited
 * too, into a file of its own (<data>/rules.md for the default). With no such file it's the one
 * that came with this version, so an edit is only kept for as long as it differs. This is only
 * words to the model: the filter, the approvals and the wrapper around every read stay in code.
 * Only the panel's token can reach this, so a model can't rewrite its own rules.
 */

export const MAX_INSTRUCTION_CHARS = MAX_USER_INSTRUCTION_CHARS;
export const MAX_RULES_CHARS = MAX_SYSTEM_RULES_CHARS;

/** Orchestrator compatibility name for the browser-safe custom-instruction error. */
export { UserInstructionsError as InstructionsError };

export function cleanInstructions(raw: unknown): string {
  return cleanUserInstructions(raw);
}

/** The built-in prompt, then your instructions, then the memory section (memory/memory-page.ts), as Claude gets it. */
export function systemPromptWith(base: string, user: string, memory = ''): string {
  return systemPromptWithUserInstructions(base, user, memory);
}

export type InstructionsOptions = {
  file: string;
  /** Where the user's edit of each system prompt is kept. */
  rulesFiles: Readonly<Record<SystemPromptId, string>>;
  /** The system prompts that came with this version. */
  builtIn: Readonly<Record<SystemPromptId, string>>;
  /** The one the user picked in the plugin settings. */
  chosen: () => Promise<SystemPromptId>;
};

/** One system prompt as it is sent, and the text it came with. */
export type SystemRules = { systemPrompt: SystemPromptId; text: string; edited: boolean; builtIn: string };

export class Instructions {
  readonly file: string;
  readonly #options: InstructionsOptions;

  constructor(options: InstructionsOptions) {
    this.file = options.file;
    this.#options = options;
  }

  /** The rules in force, or those of another prompt. A file that's empty or broken is ignored, so there are always rules. */
  async rules(named?: SystemPromptId): Promise<SystemRules> {
    const { rulesFiles, builtIn: builtIns, chosen } = this.#options;
    const systemPrompt = named ?? (await chosen());
    const builtIn = builtIns[systemPrompt];

    try {
      const text = cleanSystemRules(await readFile(rulesFiles[systemPrompt], 'utf8'));
      if (text !== '') return { systemPrompt, text, edited: true, builtIn };
    } catch (error) {
      if (!(error instanceof UserInstructionsError) && (error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
    }

    return { systemPrompt, text: builtIn.trim(), edited: false, builtIn };
  }

  /** Saves your rules for one prompt. Null, or the same text as its default, means that default again. */
  async setRules(raw: unknown, named?: SystemPromptId): Promise<SystemRules> {
    const text = raw === null ? null : cleanSystemRules(raw);
    if (text === '') throw new UserInstructionsError('the rules can\'t be empty; use "Back to the default" instead');

    const { rulesFiles, builtIn, chosen } = this.#options;
    const systemPrompt = named ?? (await chosen());
    const file = rulesFiles[systemPrompt];

    if (text === null || text === builtIn[systemPrompt].trim()) {
      await unlink(file).catch((error: NodeJS.ErrnoException) => {
        if (error.code !== 'ENOENT') throw error;
      });
    } else {
      await writeFileAtomic(file, `${text}\n`);
    }

    return this.rules(systemPrompt);
  }

  async get(): Promise<{ text: string; updatedAt: number | null }> {
    try {
      const [text, st] = await Promise.all([readFile(this.file, 'utf8'), stat(this.file)]);
      return { text: cleanInstructions(text), updatedAt: st.mtimeMs };
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') return NO_INSTRUCTIONS;
      if (error instanceof UserInstructionsError) return NO_INSTRUCTIONS; // a broken file is ignored, not half-used

      throw error;
    }
  }

  /** Saves (empty = delete). Returns what was stored. */
  async set(raw: unknown): Promise<{ text: string; updatedAt: number | null }> {
    const text = cleanInstructions(raw);

    if (text === '') {
      await unlink(this.file).catch((error: NodeJS.ErrnoException) => {
        if (error.code !== 'ENOENT') throw error;
      });
      return NO_INSTRUCTIONS;
    }

    await writeFileAtomic(this.file, `${text}\n`);
    return this.get();
  }

  /** What a turn sends as the system prompt (plus the memory section, if any). Project rules go only to a project's chat. */
  async systemPrompt(memory = '', { hasProject = false } = {}): Promise<string> {
    const { text } = await this.rules();
    return systemPromptWith(hasProject ? text : withoutProjectRules(text), (await this.get()).text, memory);
  }
}
