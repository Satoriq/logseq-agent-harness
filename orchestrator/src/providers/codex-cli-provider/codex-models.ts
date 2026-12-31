import { stat } from 'node:fs/promises';
import { toMilliseconds } from '../../../../core/src/shared/units.ts';
import type { ModelInfo } from '../provider-types.ts';
import { defaultModelFor } from './codex-catalog.ts';
import { CODEX_MISSING } from './codex-cli-provider-constants.ts';
import { listCodexModels, probeCodex } from './codex-process.ts';
import type { CodexCliOptions } from './types.ts';

const AVAILABILITY_TTL_MS = 30_000;
const CATALOG_RETRY_MS = 10_000;
const CATALOG_TTL_MS = toMilliseconds({ minutes: 5 });

/** Whether the Codex program works, and which models it offers. */
export class CodexModels {
  readonly #dependencies: Pick<CodexCliOptions, 'cwd' | 'catalogTimeout'>;
  #availability: { checkedAt: number; path: string; version: string | null; stamp: number | undefined } | null = null;
  #catalog: { expires: number; path: string; models: ModelInfo[]; error?: string } | null = null;

  get error(): string | undefined {
    if (!this.#availability?.version) return CODEX_MISSING;

    const error = this.#catalog?.error;
    return error ? `${error} Retry shortly or choose Automatic with Auto effort.` : undefined;
  }

  constructor(dependencies: Pick<CodexCliOptions, 'cwd' | 'catalogTimeout'>) {
    this.#dependencies = dependencies;
  }

  versionOf(binaryPath: string): string | null {
    return this.#availability?.path === binaryPath ? this.#availability.version : 'unknown';
  }

  /** The models of this program; none when the chosen Codex isn't installed. */
  async list(binaryPath: string | null): Promise<ModelInfo[]> {
    if (binaryPath === null) {
      this.#availability = null;
      return [];
    }

    if (!(await this.#available(binaryPath))) return [];

    const { models, error } = await this.#loadCatalog(binaryPath);
    const automatic = defaultModelFor(models);
    if (error) automatic.label += models.length ? ' (cached list)' : ' (model list unavailable)';

    return [automatic, ...models];
  }

  async #available(binaryPath: string) {
    const stamp = await stat(binaryPath).then(
      (file) => file.mtimeMs,
      () => undefined,
    );

    // A different program (an extension update, or the other source picked) is checked again at once.
    if (
      !this.#availability ||
      this.#availability.path !== binaryPath ||
      this.#availability.stamp !== stamp ||
      Date.now() - this.#availability.checkedAt > AVAILABILITY_TTL_MS
    ) {
      const previous = this.#availability;
      this.#availability = {
        stamp,
        checkedAt: Date.now(),
        path: binaryPath,
        version: await probeCodex(binaryPath, this.#dependencies.cwd, await this.#dependencies.catalogTimeout?.()),
      };
      if (previous?.version !== this.#availability.version || previous?.stamp !== stamp) this.#catalog = null;
    }

    return !!this.#availability.version;
  }

  async #loadCatalog(binaryPath: string) {
    let cached = this.#catalog?.path === binaryPath ? this.#catalog : null;

    if (!cached || Date.now() >= cached.expires) {
      const result = await listCodexModels(
        binaryPath,
        this.#dependencies.cwd,
        await this.#dependencies.catalogTimeout?.(),
      );
      // Keep only previously validated choices from this binary during a failed refresh.
      cached =
        'models' in result
          ? { path: binaryPath, expires: Date.now() + CATALOG_TTL_MS, models: result.models }
          : {
              path: binaryPath,
              expires: Date.now() + CATALOG_RETRY_MS,
              models: cached?.models ?? [],
              error: result.error,
            };
      this.#catalog = cached;
    }

    return cached;
  }
}
