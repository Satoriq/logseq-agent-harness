import type { ChatHistoryAccess } from '../../../../core/src/contracts/orchestrator-settings.ts';
import type { ToolTurnMode } from '../../../../core/src/contracts/tool.ts';
import { isRecord } from '../../../../core/src/shared/guards.ts';
import { SettingsError } from './setting-values.ts';
import type { SettingsFile, StoredSettings } from './types.ts';

type ChatHistorySettingsOptions = Pick<SettingsFile, 'update'> & {
  /** Null for a settings file that can't be read. */
  readIntact: () => Promise<StoredSettings | null>;
};

const SWITCH_OF: Partial<Record<ToolTurnMode, keyof ChatHistoryAccess>> = {
  worker: 'mentions',
  job: 'jobs',
  report: 'jobs',
};

/** Whether @ai and jobs may read the saved chats. Both are on until the user switches them off. */
export class ChatHistorySettings {
  readonly #options: ChatHistorySettingsOptions;

  constructor(options: ChatHistorySettingsOptions) {
    this.#options = options;
  }

  /** A damaged file may have said no, so it means no. */
  async access(): Promise<ChatHistoryAccess> {
    const stored = await this.#options.readIntact();
    if (stored === null) return { mentions: false, jobs: false };
    if (stored.chatHistory === undefined) return { mentions: true, jobs: true };

    const saved = isRecord(stored.chatHistory) ? stored.chatHistory : {};
    return { mentions: saved.mentions === true, jobs: saved.jobs === true };
  }

  /** Undefined for a turn that has no switch. */
  async readsChats(mode: ToolTurnMode | undefined): Promise<boolean | undefined> {
    const name = mode && SWITCH_OF[mode];
    return name && (await this.access())[name];
  }

  async save(raw: unknown): Promise<ChatHistoryAccess> {
    if (!isRecord(raw) || typeof raw.mentions !== 'boolean' || typeof raw.jobs !== 'boolean') {
      throw new SettingsError('"chatHistory" needs mentions and jobs, each true or false');
    }

    const chatHistory = { mentions: raw.mentions, jobs: raw.jobs };
    await this.#options.update(() => ({ chatHistory }));
    return chatHistory;
  }
}
