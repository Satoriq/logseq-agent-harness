import type { OrchestratorClient } from '../../src/transport/orchestrator-client/index.ts';
import { claudeProgram } from '../agent/claude-program.ts';
import type { GraphState, StateBlock } from '../practice/graph-state.ts';
import { readLiveState } from '../practice/live-state.ts';
import type { PracticeNotes } from '../practice/practice-notes.ts';
import { placeFolder } from '../practice/place-folder.ts';
import { PracticePlace } from '../practice/practice-place.ts';
import type { PracticeBase } from '../practice/practice-place.ts';
import { compareStates } from '../work/state-changes.ts';
import type { StateChanges } from '../work/state-changes.ts';
import { HARNESS_ERROR, LOCAL_WINDOW_TOKENS } from './harness-constants.ts';
import type { EngineName } from './harness-constants.ts';
import { LabApp } from './lab-app.ts';
import { filesWith } from './lab-files.ts';
import { LabChat } from './lab-chat.ts';
import type { LabUser } from './lab-chat.ts';
import { ScriptedClaude } from './scripted-claude.ts';
import { ScriptedModel } from './scripted-model.ts';
import { ScriptedOllama } from './scripted-ollama.ts';

export type LabOptions = {
  slot: number;
  base: PracticeBase;
  notes: PracticeNotes;
  config: Record<string, unknown>;
};

/** Where a program looks for the files of Claude Code. */
const CONFIG_VARIABLE = 'CLAUDE_CONFIG_DIR';

type LabParts = { place: PracticePlace; model: ScriptedModel; local: ScriptedOllama; claude: ScriptedClaude };

/** A practice graph with a real Orchestrator and the real `claude` program. Only the two models are scripts. */
export class HarnessLab {
  readonly place: PracticePlace;
  /** Plays Claude's model, in the cloud. */
  readonly model: ScriptedModel;
  /** Plays a model that runs on this Mac. */
  readonly local: ScriptedOllama;
  readonly notes: PracticeNotes;
  /** Numbers that a check has measured, such as the size of a request. */
  readonly costs: Record<string, number> = {};
  readonly #claude: ScriptedClaude;
  readonly #chats: LabChat[] = [];

  private constructor(notes: PracticeNotes, { place, model, local, claude }: LabParts) {
    this.notes = notes;
    this.place = place;
    this.model = model;
    this.local = local;
    this.#claude = claude;
  }

  static async open({ slot, base, notes, config }: LabOptions): Promise<HarnessLab> {
    const program = await claudeProgram();
    const [model, local] = await Promise.all([ScriptedModel.start(), ScriptedOllama.start()]);
    const claude = new ScriptedClaude(program, { url: model.url, folder: placeFolder(slot) });

    try {
      const place = await PracticePlace.open(slot, base, {
        claudeScript: claude.script,
        config: { ollamaUrl: local.url, ollamaContext: LOCAL_WINDOW_TOKENS, ...config },
        environment: { [CONFIG_VARIABLE]: claude.configFolder },
      });
      return new HarnessLab(notes, { place, model, local, claude });
    } catch (error) {
      model.close();
      local.close();
      throw error;
    }
  }

  measure(name: string, value: number): void {
    this.costs[name] = value;
  }

  get client(): OrchestratorClient {
    return this.place.orchestrator.client;
  }

  /** The UUID of the note that has this ^key. */
  id(key: string): string {
    const uuid = this.notes.blocksByKey.get(key)?.uuid;
    if (uuid === undefined) throw new Error(HARNESS_ERROR.noKey(key));

    return uuid;
  }

  /** What the note says at the start. */
  textOf(key: string): string {
    return this.notes.blocksByKey.get(key)?.text ?? '';
  }

  /** A new chat, or one that is there already. */
  async chat(engine: EngineName = 'cloud', id?: string): Promise<LabChat> {
    const { place, model, local } = this;
    const chat = await LabChat.open({ place, models: { cloud: model, local } }, engine, id);
    this.#chats.push(chat);
    return chat;
  }

  /** A chat of its own in which the model calls one tool. Returns what the model gets back. */
  async call(tool: string, input: Record<string, unknown>, user?: LabUser): Promise<string> {
    const turn = await (await this.chat()).say();
    const result = await turn.call(tool, input, user);
    await turn.end();
    return result;
  }

  /** Another program that uses the tools of the Orchestrator. */
  app(): Promise<LabApp> {
    return LabApp.connect(this.place.orchestrator);
  }

  /** A program that is connected to one project only. */
  async projectApp(project: string): Promise<LabApp> {
    const { orchestrator } = this.place;
    await this.client.projects.changeApps(project, { action: 'connect', app: 'claude-code' });
    return LabApp.ofProject(orchestrator, project);
  }

  /** The files that have these words in them, of all that the Orchestrator and Claude Code have written. */
  async filesWith(words: string): Promise<string[]> {
    const folders = [this.place.orchestrator.folder, this.#claude.configFolder];
    return (await Promise.all(folders.map((folder) => filesWith(folder, words)))).flat();
  }

  state(): Promise<GraphState> {
    return readLiveState(this.place.root);
  }

  /** The block as it is now. */
  async block(key: string): Promise<StateBlock | undefined> {
    return (await this.state()).blocks.get(this.id(key));
  }

  /** The `claude` that is at work right now dies. */
  killClaude(): Promise<void> {
    return this.#claude.kill();
  }

  /** What is different in the graph after this. */
  async changesBy(action: () => Promise<unknown>): Promise<StateChanges> {
    const before = await this.state();
    await action();
    return compareStates(before, await this.state());
  }

  async close(): Promise<void> {
    for (const chat of this.#chats) chat.close();

    this.model.close();
    this.local.close();
    await this.#claude.close().finally(() => this.place.close());
  }
}
