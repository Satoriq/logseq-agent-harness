import { MODE_PROMPT_LIMIT, type ModePrompt } from '../../../../core/src/contracts/mode-prompts.ts';
import { DEFAULT_PROMPTS } from '../../prompts/mode-prompts.ts';
import type { Effort } from '../../providers/provider-types.ts';
import { isEffort } from '../../providers/provider-utils.ts';
import { readClaudeGoal } from '../../../../core/src/contracts/chat-commands.ts';
import { DEFAULT_OPTIONS } from '../../../../core/src/contracts/chat-memory.ts';
import type { MemoryOptions } from '../../../../core/src/contracts/chat-memory.ts';
import { isRecord } from '../../../../core/src/shared/guards.ts';
import { WORK_DEFAULTS, readWorkLimits } from '../../../../core/src/contracts/work-limits.ts';
import { ASK_FOR_ALL } from '../../../../core/src/contracts/orchestrator-settings.ts';
import type { WorkLimits } from '../../../../core/src/contracts/work-limits.ts';
import { copyFile, readFile } from 'node:fs/promises';
import type { AutoApplyMode } from '../orchestrator-configuration/index.ts';
import { writeFileAtomic } from '../orchestrator-configuration/index.ts';
import type { ClaudeSource } from '../../../../core/src/contracts/orchestrator-api.ts';
import { isExtraSource } from '../../providers/installed-programs.ts';
import { isCodexSource } from '../../providers/codex-locator/index.ts';
import { DEFAULT_MEMORY_WORDS, MEMORY_WORD_CHOICES } from '../../memory/memory-page/index.ts';
import type { CodexSource } from '../../providers/codex-locator/index.ts';
import { ChatHistorySettings } from './chat-history-settings.ts';
import { AiTagSettings } from './ai-tag-settings.ts';
import { SystemPromptSettings } from './system-prompt-settings.ts';
import { TaskJobSettings } from './task-job-settings.ts';
import { TermsSettings } from './terms-settings.ts';
import type {
  AdvancedGraphTools,
  AppAccess,
  AutoApprove,
  ModelChoice,
  SandboxChoice,
  SettingsFile,
  SettingsOptions,
  StoredSettings,
} from './types.ts';
import {
  cleanAdvancedGraphTools,
  cleanApiTimeoutMinutes,
  cleanAppAccess,
  cleanAutoApprove,
  cleanBannedWordsSetting,
  cleanSandbox,
  DEFAULT_API_TIMEOUT_MINUTES,
  joinedGraphBannedWords,
  NO_SANDBOX,
  parseMemoryOptions,
  savedAdvancedGraphTools,
  SettingsError,
} from './setting-values.ts';

export type WorkerChoice = ModelChoice & { effort?: Effort; fast?: boolean };
export type { AdvancedGraphTools, AutoApprove, ModelChoice, SandboxChoice } from './types.ts';
export {
  cleanApiTimeoutMinutes,
  cleanAutoApprove,
  cleanBannedWordsSetting,
  cleanSandbox,
  DEFAULT_API_TIMEOUT_MINUTES,
  MAX_API_TIMEOUT_MINUTES,
  MIN_API_TIMEOUT_MINUTES,
  SettingsError,
} from './setting-values.ts';

/**
 * Settings you change in the panel. They live in the orchestrator because the orchestrator enforces them,
 * and only the panel's token can reach them, so a model can't approve its own changes.
 *
 * Auto-approve is kept per graph, so ticking a box on a test graph says nothing about another.
 * Once saved for a graph, it replaces config.json's autoApply for that graph. `graph` follows the
 * one Logseq has open.
 */

/** Shown instead of an answer: without the list, nothing can say which text must stay out. */
const DAMAGED_BANNED_WORDS =
  "Your banned words can't be read because settings.json is damaged, so nothing was sent. Restore a valid settings.json before retrying.";
/** Added to the name of a damaged settings file before a new one replaces it. */
const DAMAGED_FILE_SUFFIX = '.damaged';
const MEMORY_SAVING_OFF: MemoryOptions = { ...DEFAULT_OPTIONS, cloud: false, local: false };

/** What the boxes show for a graph you never saved them for. */
export function autoApproveFrom(mode: AutoApplyMode): AutoApprove {
  return { writes: mode !== 'none', edits: mode === 'all', deletes: mode === 'all' };
}

const NOTHING_AUTO: AutoApprove = { writes: false, edits: false, deletes: false };

export class Settings {
  graph: string | null;
  #file: string;
  #fallback: (graph: string | null) => AutoApprove;
  /** What the file said when it could last be read. A file damaged later must not undo your choices. */
  #lastGood: StoredSettings | null = null;
  /** One settings file belongs to this instance: serialize updates so their read/merge/write cycle is whole. */
  #writes: Promise<void> = Promise.resolve();
  readonly #groupFile: SettingsFile = {
    read: () => this.#read(),
    update: (patch) => this.#enqueueWrite(async () => this.#write(patch(await this.#read()))),
  };
  readonly aiTag = new AiTagSettings(this.#groupFile);
  readonly systemPrompt = new SystemPromptSettings(this.#groupFile);
  readonly terms = new TermsSettings(this.#groupFile);
  readonly chatHistory = new ChatHistorySettings({
    update: this.#groupFile.update,
    readIntact: () => this.#readIntact(),
  });
  readonly taskJobs = new TaskJobSettings({
    ...this.#groupFile,
    graph: () => this.graph,
  });

  constructor(options: SettingsOptions) {
    this.#file = options.file;
    this.graph = options.graph;
    this.#fallback = options.fallback;
  }

  /** The saved settings, or null when the file is there but can't be read. A missing file is a new setup. */
  async #readFile(): Promise<StoredSettings | null> {
    try {
      const parsed = JSON.parse(await readFile(this.#file, 'utf8')) as unknown;
      return isRecord(parsed) ? parsed : null;
    } catch (error) {
      return (error as NodeJS.ErrnoException).code === 'ENOENT' ? {} : null;
    }
  }

  /** As `#readFile`, but a file damaged while the Orchestrator runs keeps its last readable contents. */
  async #readIntact(): Promise<StoredSettings | null> {
    this.#lastGood = (await this.#readFile()) ?? this.#lastGood;
    return this.#lastGood;
  }

  async #read(): Promise<StoredSettings> {
    return (await this.#readIntact()) ?? {};
  }

  async #readAutoApprove(): Promise<Record<string, unknown>> {
    const { autoApprove } = await this.#read();
    return autoApprove !== null && typeof autoApprove === 'object' ? (autoApprove as Record<string, unknown>) : {};
  }

  async #write(patch: StoredSettings): Promise<void> {
    // Keep a damaged file for repair by hand. Saving chats stays off until it is chosen again.
    if ((await this.#readFile()) === null) await copyFile(this.#file, `${this.#file}${DAMAGED_FILE_SUFFIX}`);

    const current = await this.#readIntact();
    if (!current) throw new SettingsError(DAMAGED_BANNED_WORDS);

    const updated = { ...current, ...patch };
    await writeFileAtomic(this.#file, `${JSON.stringify(updated, null, 2)}\n`);
    this.#lastGood = updated;
  }

  #enqueueWrite<T>(work: () => Promise<T>): Promise<T> {
    const pendingWrite = this.#writes.then(work, work);
    // Keep the queue usable after a rejected input or a disk error, while returning that error to
    // the caller that caused it.
    this.#writes = pendingWrite.then(
      () => undefined,
      () => undefined,
    );
    return pendingWrite;
  }

  /** What you saved for this graph. Null if you never did, or the file is damaged: nothing here grants more than config.json. */
  async saved(): Promise<AutoApprove | null> {
    if (this.graph === null) return null;

    try {
      const entry = (await this.#readAutoApprove())[this.graph];
      return entry === undefined ? null : cleanAutoApprove(entry);
    } catch {
      return null;
    }
  }

  async autoApprove(): Promise<AutoApprove> {
    return (await this.saved()) ?? this.#fallback(this.graph);
  }

  async setAutoApprove(raw: unknown): Promise<AutoApprove> {
    const value = cleanAutoApprove(raw);
    return this.#enqueueWrite(async () => {
      if (this.graph === null) throw new SettingsError('No graph is set in config.json.');

      await this.#write({ autoApprove: { ...(await this.#readAutoApprove()), [this.graph]: value } });
      return value;
    });
  }

  /** Raw query/tree access is an explicit per-graph choice. */
  async advancedGraphTools(): Promise<AdvancedGraphTools> {
    const all = (await this.#read()).advancedGraphTools as Record<string, unknown> | undefined;
    return savedAdvancedGraphTools(this.graph === null ? undefined : all?.[this.graph]);
  }

  async setAdvancedGraphTools(raw: unknown): Promise<AdvancedGraphTools> {
    const value = cleanAdvancedGraphTools(raw);
    return this.#enqueueWrite(async () => {
      if (this.graph === null) throw new SettingsError('No graph is set in config.json.');

      const stored = await this.#read();
      const all = stored.advancedGraphTools as Record<string, unknown> | undefined;
      // This entry drops its old per-graph words, so keep them in the global list first.
      const migrated = stored.bannedWords === undefined ? { bannedWords: joinedGraphBannedWords(all) } : {};
      await this.#write({ ...migrated, advancedGraphTools: { ...all, [this.graph]: value } });
      return value;
    });
  }

  /**
   * The banned words of the open graph: checked in the notes, memory and attachments any model is given.
   * The panel keeps a list per graph; the older global list covers a graph it hasn't sent.
   * Before it was global, each graph kept its own list for the advanced raw tools; until you save
   * this list once, those older lists are joined, so no word you banned is dropped.
   * Throws when the list is there but can't be read: an empty list would let everything through.
   */
  async bannedWords(): Promise<string[]> {
    const stored = await this.#readIntact();
    if (stored === null) throw new SettingsError(DAMAGED_BANNED_WORDS);

    const byGraph = this.#graphBannedWords(stored);
    const name = this.graph ?? '';
    const words = Object.hasOwn(byGraph, name) ? byGraph[name] : stored.bannedWords;
    if (words === undefined) return joinedGraphBannedWords(stored.advancedGraphTools);
    if (!Array.isArray(words)) throw new SettingsError(DAMAGED_BANNED_WORDS);

    return cleanBannedWordsSetting(words);
  }

  #graphBannedWords(stored: StoredSettings): Record<string, unknown> {
    const { graphBannedWords } = stored;
    if (graphBannedWords === undefined) return {};
    if (!isRecord(graphBannedWords)) throw new SettingsError(DAMAGED_BANNED_WORDS);

    return graphBannedWords;
  }

  /** With a graph, that graph's list. Without one, the list for every graph, the open one included. */
  async setBannedWords(raw: unknown, graph?: string): Promise<string[]> {
    const value = cleanBannedWordsSetting(raw);
    return this.#enqueueWrite(async () => {
      const graphBannedWords = { ...this.#graphBannedWords(await this.#read()) };

      if (graph === undefined) {
        delete graphBannedWords[this.graph ?? ''];
        await this.#write({ bannedWords: value, graphBannedWords });
      } else await this.#write({ graphBannedWords: { ...graphBannedWords, [graph]: value } });

      return value;
    });
  }

  async workLimits(): Promise<WorkLimits> {
    try {
      return readWorkLimits((await this.#read()).workLimits ?? {});
    } catch {
      return { ...WORK_DEFAULTS };
    }
  }

  async setWorkLimits(raw: unknown): Promise<WorkLimits> {
    return this.#enqueueWrite(async () => {
      let workLimits: WorkLimits;

      try {
        workLimits = readWorkLimits(raw);
      } catch (error) {
        throw new SettingsError((error as Error).message);
      }

      await this.#write({ workLimits });
      return workLimits;
    });
  }

  /** The API-key safety deadline, in minutes. A damaged stored value falls back to one hour. */
  async apiTimeoutMinutes(): Promise<number> {
    try {
      return cleanApiTimeoutMinutes((await this.#read()).apiTimeoutMinutes);
    } catch {
      return DEFAULT_API_TIMEOUT_MINUTES;
    }
  }

  async setApiTimeoutMinutes(raw: unknown): Promise<number> {
    const value = cleanApiTimeoutMinutes(raw);
    return this.#enqueueWrite(async () => {
      await this.#write({ apiTimeoutMinutes: value });
      return value;
    });
  }

  /** undefined: never chosen. null: off, and a damaged value counts as off, so text only goes where you sent it. */
  async consult(): Promise<ModelChoice | null | undefined> {
    const { consult: storedConsult } = await this.#read();
    if (storedConsult === undefined) return undefined;

    const consultationChoice = storedConsult as Partial<ModelChoice> | null;
    return typeof consultationChoice?.provider === 'string' && typeof consultationChoice.model === 'string'
      ? { provider: consultationChoice.provider, model: consultationChoice.model }
      : null;
  }

  async setConsult(target: ModelChoice | null): Promise<void> {
    await this.#enqueueWrite(async () => this.#write({ consult: target }));
  }

  /** undefined: never chosen. null: off, and a damaged value counts as off. */
  async worker(): Promise<WorkerChoice | null | undefined> {
    const { worker: storedWorker } = await this.#read();
    if (storedWorker === undefined) return undefined;

    const workerChoice = storedWorker as Partial<WorkerChoice> | null;
    return typeof workerChoice?.provider === 'string' && typeof workerChoice.model === 'string'
      ? {
          provider: workerChoice.provider,
          model: workerChoice.model,
          ...(workerChoice.provider === 'codex' && workerChoice.fast === true ? { fast: true } : {}),
          ...(isEffort(workerChoice.effort) ? { effort: workerChoice.effort } : {}),
        }
      : null;
  }

  async setWorker(target: WorkerChoice | null): Promise<void> {
    await this.#enqueueWrite(async () => this.#write({ worker: target }));
  }

  /** The Auto-approve boxes for @ai, per graph like the ones for chats. Nothing unless you tick it. */
  async workerAuto(): Promise<AutoApprove> {
    if (this.graph === null) return NOTHING_AUTO;

    const perGraphAutoApprove = (await this.#read()).workerAuto as Record<string, unknown> | undefined;

    try {
      return perGraphAutoApprove?.[this.graph] === undefined
        ? NOTHING_AUTO
        : cleanAutoApprove(perGraphAutoApprove[this.graph]);
    } catch {
      return NOTHING_AUTO;
    }
  }

  async setWorkerAuto(raw: unknown): Promise<AutoApprove> {
    const value = cleanAutoApprove(raw);
    return this.#enqueueWrite(async () => {
      if (this.graph === null) throw new SettingsError('No graph is set in config.json.');

      const perGraphAutoApprove = (await this.#read()).workerAuto as Record<string, unknown> | undefined;
      await this.#write({ workerAuto: { ...perGraphAutoApprove, [this.graph]: value } });
      return value;
    });
  }

  /** What connected apps may change without a card. A missing or damaged value means a card for everything. */
  async appAccess(): Promise<AppAccess> {
    try {
      return cleanAppAccess((await this.#read()).appAccess);
    } catch {
      return ASK_FOR_ALL;
    }
  }

  async setAppAccess(raw: unknown): Promise<AppAccess> {
    const appAccess = cleanAppAccess(raw);
    return this.#enqueueWrite(async () => {
      await this.#write({ appAccess });
      return appAccess;
    });
  }

  /** Off unless you turn it on, and a damaged value counts as off. */
  async sandbox(): Promise<SandboxChoice> {
    try {
      return cleanSandbox((await this.#read()).sandbox);
    } catch {
      return NO_SANDBOX;
    }
  }

  async setSandbox(raw: unknown): Promise<SandboxChoice> {
    const value = cleanSandbox(raw);
    return this.#enqueueWrite(async () => {
      await this.#write({ sandbox: value });
      return value;
    });
  }

  /** Whether @ai may search the web, for a model that can. Off unless you turn it on. */
  async workerWeb(): Promise<boolean> {
    return (await this.#read()).workerWeb === true;
  }

  async setWorkerWeb(on: unknown): Promise<boolean> {
    if (typeof on !== 'boolean') throw new SettingsError('"workerWeb" must be true or false');

    return this.#enqueueWrite(async () => {
      await this.#write({ workerWeb: on });
      return on;
    });
  }

  /** Whether ended chats are saved in "AI chats memory". A damaged file may have said no, so it means no. */
  async chatMemory() {
    const stored = await this.#readIntact();
    if (stored === null) return MEMORY_SAVING_OFF;

    const value = stored.chatMemory;
    return value === undefined ? DEFAULT_OPTIONS : parseMemoryOptions(value);
  }
  async setChatMemory(value: unknown) {
    const chatMemory = parseMemoryOptions(value);
    return this.#enqueueWrite(async () => {
      await this.#write({ chatMemory });
      return chatMemory;
    });
  }

  /** How many words of the AI Memory page go with each message; 0 sends none. */
  async memoryWords(): Promise<number> {
    const stored = (await this.#read()).memoryWords;
    return typeof stored === 'number' && MEMORY_WORD_CHOICES.includes(stored) ? stored : DEFAULT_MEMORY_WORDS;
  }

  async setMemoryWords(raw: unknown): Promise<number> {
    if (typeof raw !== 'number' || !MEMORY_WORD_CHOICES.includes(raw)) {
      throw new SettingsError(`"memoryWords" must be one of ${MEMORY_WORD_CHOICES.join(', ')}`);
    }

    return this.#enqueueWrite(async () => {
      await this.#write({ memoryWords: raw });
      return raw;
    });
  }

  /** Whether a memory from what you typed is saved without a card (memory-saving). On unless you turn it off. */
  async memoryAuto(): Promise<boolean> {
    const stored = await this.#readIntact();
    // A damaged file may have said "always ask".
    return stored !== null && stored.memoryAuto !== false;
  }

  async setMemoryAuto(on: unknown): Promise<boolean> {
    if (typeof on !== 'boolean') throw new SettingsError('"memoryAuto" must be true or false');

    return this.#enqueueWrite(async () => {
      await this.#write({ memoryAuto: on });
      return on;
    });
  }

  async modePrompt(key: ModePrompt): Promise<string> {
    const { modePrompts } = await this.#read();
    const value = isRecord(modePrompts) ? modePrompts[key] : undefined;
    return typeof value === 'string' && value.trim() && value.length <= MODE_PROMPT_LIMIT && !value.includes('\0')
      ? value
      : DEFAULT_PROMPTS[key];
  }

  async setModePrompt(key: ModePrompt, value: unknown): Promise<void> {
    if (typeof value !== 'string' || value.length > MODE_PROMPT_LIMIT || value.includes('\0')) {
      throw new SettingsError('Invalid prompt.');
    }

    const text = value.trim();
    await this.#groupFile.update(({ modePrompts }) => {
      const prompts = isRecord(modePrompts) ? { ...modePrompts } : {};
      if (text && text !== DEFAULT_PROMPTS[key]) prompts[key] = text;
      else delete prompts[key];

      return { modePrompts: prompts };
    });
  }

  async claudeGoal() {
    return readClaudeGoal((await this.#read()).claudeGoal);
  }

  async setClaudeGoal(raw: unknown) {
    const claudeGoal = readClaudeGoal(raw);
    if (!claudeGoal) throw new SettingsError('Invalid Claude Code goal settings.');
    return this.#enqueueWrite(async () => {
      await this.#write({ claudeGoal });
      return claudeGoal;
    });
  }

  async claudeSource(): Promise<ClaudeSource | null> {
    const { claudeSource } = await this.#read();
    return claudeSource === 'desktop' || claudeSource === 'cli' || isExtraSource(claudeSource) ? claudeSource : null;
  }

  async setClaudeSource(raw: unknown): Promise<ClaudeSource> {
    if (raw !== 'desktop' && raw !== 'cli' && !isExtraSource(raw)) {
      throw new SettingsError('Choose Claude Desktop or standalone CLI');
    }

    return this.#enqueueWrite(async () => {
      await this.#write({ claudeSource: raw });
      return raw;
    });
  }

  /** The Codex you picked in the panel, or null until you pick: the orchestrator then uses what it finds. */
  async codexSource(): Promise<CodexSource | null> {
    const stored = (await this.#read()).codexSource;
    return isCodexSource(stored) ? stored : null;
  }

  async setCodexSource(raw: unknown): Promise<CodexSource> {
    if (!isCodexSource(raw)) throw new SettingsError('"codexSource" must be "extension" or "cli"');

    return this.#enqueueWrite(async () => {
      await this.#write({ codexSource: raw });
      return raw;
    });
  }
}
