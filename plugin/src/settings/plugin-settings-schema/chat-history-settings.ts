import type { SettingSchemaDesc } from '@logseq/libs/dist/LSPlugin';
import type { ChatHistoryAccess } from '../../../../core/src/contracts/orchestrator-settings.ts';
import { switchSetting } from './settings-sections.ts';
import type { SettingText } from './settings-text-constants.ts';

const MENTIONS_KEY = 'chatHistoryMentions';
const JOBS_KEY = 'chatHistoryJobs';
const LOCAL_KEY = 'chatHistoryLocal';

/** The Orchestrator keeps a copy of these two. */
export const CHAT_HISTORY_ORCHESTRATOR_KEYS = [MENTIONS_KEY, JOBS_KEY] as const;

const SWITCHES: readonly { key: keyof ChatHistorySettings; text: SettingText }[] = [
  {
    key: MENTIONS_KEY,
    text: [
      'Allow @ai to access chat history',
      'Replies to @ai can find and read your saved chats. Off keeps the page "AI chats memory" from them, also when they search by words or ask for the page by name. Claude and Codex answer @ai from your question alone, so this changes nothing for them.',
    ],
  },
  {
    key: JOBS_KEY,
    text: [
      'Allow jobs to access chat history',
      'Jobs, and tasks with the tag #job, can find and read your saved chats. Off keeps the page "AI chats memory" from them.',
    ],
  },
  {
    key: LOCAL_KEY,
    text: [
      'Allow browser-local models to access chat history',
      'Chats with a model that runs inside Logseq can find and read your saved chats. Off keeps the page "AI chats memory" from them. A chat that searches only its project finds no past chats by meaning.',
    ],
  },
];

export type ChatHistorySettings = { [MENTIONS_KEY]?: boolean; [JOBS_KEY]?: boolean; [LOCAL_KEY]?: boolean };

export function chatHistoryAccess(settings: ChatHistorySettings): ChatHistoryAccess & { local: boolean } {
  return {
    mentions: settings[MENTIONS_KEY] !== false,
    jobs: settings[JOBS_KEY] !== false,
    local: settings[LOCAL_KEY] !== false,
  };
}

export function chatHistorySettings(): SettingSchemaDesc[] {
  return SWITCHES.map(({ key, text }) => switchSetting(key, text, true));
}
