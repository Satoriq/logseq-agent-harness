import { TERMS_VERSION } from '../../../../core/src/contracts/terms.ts';
import { SettingsError } from './setting-values.ts';
import type { SettingsFile } from './types.ts';

/** Which terms the user accepted in Logseq. The plugin says so each time it connects. */
export class TermsSettings {
  readonly #file: SettingsFile;

  constructor(file: SettingsFile) {
    this.#file = file;
  }

  /** Whether they accepted the terms this Orchestrator came with. Nothing saved, or an older version, means no. */
  async isAccepted(): Promise<boolean> {
    return (await this.#file.read()).acceptedTerms === TERMS_VERSION;
  }

  async accept(version: unknown): Promise<string> {
    if (typeof version !== 'string' || version === '') throw new SettingsError('"acceptedTerms" must be a version');

    await this.#file.update(() => ({ acceptedTerms: version }));
    return version;
  }
}
