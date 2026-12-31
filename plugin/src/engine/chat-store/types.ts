import type { ProjectChoice } from '../../../../core/src/contracts/projects.ts';
import type { ExclusiveLock, KeyValueStore } from '../../../../core/src/contracts/storage-port.ts';

/** Increment this only with an explicit engine-chat migration. */
export const ENGINE_CHAT_JOURNAL_VERSION = 1 as const;

export type EngineChatRole = 'user' | 'assistant';

/** Durable metadata recovered from the first record in one chat's JSONL journal. */
export type EngineChatMetadata = {
  instructions?: string;
  /** The id of its project's page. */
  project?: string;
  version: typeof ENGINE_CHAT_JOURNAL_VERSION;
  id: string;
  title: string;
  createdAt: number;
  updatedAt: number;
  /** Derived from the journal rather than trusted from a separate mutable index. */
  messageCount: number;
};

/** A persisted plugin-engine transcript record. It deliberately has no graph or provider fields yet. */
export type EngineChatMessage = {
  version: typeof ENGINE_CHAT_JOURNAL_VERSION;
  id: string;
  sequence: number;
  role: EngineChatRole;
  text: string;
  createdAt: number;
};

/** A user's message can change what the chat keeps. What it leaves out stays as it was. */
export type EngineChatInput = {
  text: string;
  /** Empty clears them. */
  instructions?: string;
  /** null for a chat that leaves its project. */
  project?: ProjectChoice | undefined;
};

export type EngineChat = {
  meta: EngineChatMetadata;
  messages: EngineChatMessage[];
};

/**
 * The store receives only portable storage and locking contracts. Production
 * construction must pass the engine-v1 ScopedFileStorage and WebExclusiveLock
 * adapters, never Logseq settings or an orchestrator filesystem store.
 */
export type EngineChatStoreOptions = {
  storage: KeyValueStore;
  lock: ExclusiveLock;
  now?: () => number;
  createId?: () => string;
};
