import { DEFAULT_SYSTEM_PROMPT, parseSystemPromptId } from '../../../../core/src/contracts/system-prompts.ts';
import type { SystemPromptId } from '../../../../core/src/contracts/system-prompts.ts';
import { SettingsError } from './setting-values.ts';
import type { SettingsFile } from './types.ts';

/** Which system prompt the user chose in the plugin settings. */
export class SystemPromptSettings {
  readonly #file: SettingsFile;

  constructor(file: SettingsFile) {
    this.#file = file;
  }

  /** Nothing saved, or a prompt that this version doesn't have, means the default. */
  async chosen(): Promise<SystemPromptId> {
    return parseSystemPromptId((await this.#file.read()).systemPrompt) ?? DEFAULT_SYSTEM_PROMPT;
  }

  async choose(raw: unknown): Promise<SystemPromptId> {
    const systemPrompt = parseSystemPromptId(raw);
    if (systemPrompt === null) throw new SettingsError('"systemPrompt" must name one of the system prompts');

    await this.#file.update(() => ({ systemPrompt }));
    return systemPrompt;
  }
}
