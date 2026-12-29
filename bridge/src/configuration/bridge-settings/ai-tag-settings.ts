import { AI_TAG_NAME_PROBLEM, aiTagNames, parseAiTagName } from '../../../../core/src/contracts/ai-tag.ts';
import type { AiTagNames } from '../../../../core/src/contracts/ai-tag.ts';
import { SettingsError, textItems } from './setting-values.ts';
import type { SettingsFile } from './types.ts';

/** The tag on what the AI writes into the notes: whether it is added, its name, and the names it had before. */
export class AiTagSettings {
  readonly #file: SettingsFile;

  constructor(file: SettingsFile) {
    this.#file = file;
  }

  async isEnabled(): Promise<boolean> {
    return (await this.#file.read()).aiTagEnabled !== false;
  }

  async setEnabled(on: unknown): Promise<boolean> {
    if (typeof on !== 'boolean') throw new SettingsError('"aiTagEnabled" must be true or false');

    await this.#file.update(() => ({ aiTagEnabled: on }));
    return on;
  }

  /** The name the user gave the tag, and every name it was written under. `fallback` counts until they give one. */
  async names(fallback: string): Promise<AiTagNames> {
    const { aiTagName, aiTagsUsed } = await this.#file.read();
    return aiTagNames(parseAiTagName(aiTagName) ?? fallback, [fallback, ...textItems(aiTagsUsed)]);
  }

  async rename(raw: unknown): Promise<string> {
    const aiTagName = parseAiTagName(raw);
    if (aiTagName === null) throw new SettingsError(AI_TAG_NAME_PROBLEM);

    await this.#file.update(() => ({ aiTagName }));
    return aiTagName;
  }

  async addUsed(name: string): Promise<void> {
    if (textItems((await this.#file.read()).aiTagsUsed).includes(name)) return;

    await this.#file.update(({ aiTagsUsed }) => ({ aiTagsUsed: [...new Set([...textItems(aiTagsUsed), name])] }));
  }
}
