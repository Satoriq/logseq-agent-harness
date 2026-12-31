import { readFile } from 'node:fs/promises';
import { parsePanelState } from '../../../../core/src/contracts/panel-state.ts';
import type {
  PanelState,
  PanelStateWriter,
  SharedLayout,
  SharedPreferences,
} from '../../../../core/src/contracts/panel-state.ts';
import { writeFileAtomic } from '../orchestrator-configuration/index.ts';

/**
 * The tabs and chat preferences the panel in Logseq shares with the one in the Logseq AI app, in one file of
 * the Orchestrator's data folder. Writes run one after another, so two panels saving at once both count.
 */
export class PanelStateStore {
  readonly #file: string;
  #state: PanelState | null = null;
  #writes: Promise<unknown> = Promise.resolve();

  constructor(file: string) {
    this.#file = file;
  }

  async read(): Promise<PanelState> {
    if (this.#state) return this.#state;

    try {
      this.#state = parsePanelState(JSON.parse(await readFile(this.#file, 'utf8')));
    } catch {
      this.#state = { layout: null, preferences: {} };
    }

    return this.#state;
  }

  /** A newer layout from one panel; the other applies it when it next shows. */
  saveLayout(text: string, by: PanelStateWriter): Promise<SharedLayout> {
    return this.#change((state) => {
      const layout = { text, revision: (state.layout?.revision ?? 0) + 1, by };
      return { state: { ...state, layout }, result: layout };
    });
  }

  /** The plugin's preferences, whole: a key it no longer has is gone here too. */
  savePreferences(preferences: SharedPreferences): Promise<SharedPreferences> {
    return this.#change((state) => ({ state: { ...state, preferences }, result: preferences }));
  }

  #change<Result>(apply: (state: PanelState) => { state: PanelState; result: Result }): Promise<Result> {
    const run = this.#writes.then(async () => {
      const { state, result } = apply(await this.read());
      await writeFileAtomic(this.#file, `${JSON.stringify(state)}\n`);
      this.#state = state;
      return result;
    });
    this.#writes = run.catch(() => undefined);
    return run;
  }
}
