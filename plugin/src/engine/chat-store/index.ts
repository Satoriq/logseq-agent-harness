import type { ExclusiveLock, KeyValueStore } from '../../../../core/src/contracts/storage-port.ts';
import type { DigestPort } from '../../../../core/src/contracts/runtime.ts';
import { branchTitle, messagesThroughReply } from '../../../../core/src/contracts/chat-branch.ts';
import { isRecord, isLowercaseUuid, UUID_PATTERN } from '../../../../core/src/shared/guards.ts';
import { omitKeys, omitUndefined } from '../../../../core/src/shared/objects.ts';
import { log } from '../../shared/logger.ts';
import { createWebExclusiveLock, pluginEngineGraphStorageScope, ScopedFileStorage } from '../storage/index.ts';
import type { FileStorageLike, WebLocksNavigatorLike } from '../storage/index.ts';
import { ENGINE_CHAT_JOURNAL_VERSION } from './types.ts';
import type {
  EngineChat,
  EngineChatInput,
  EngineChatMessage,
  EngineChatMetadata,
  EngineChatRole,
  EngineChatStoreOptions,
} from './types.ts';

export { ENGINE_CHAT_JOURNAL_VERSION } from './types.ts';
export type {
  EngineChat,
  EngineChatInput,
  EngineChatMessage,
  EngineChatMetadata,
  EngineChatRole,
  EngineChatStoreOptions,
} from './types.ts';

/** FileStorage keys below engine-v1/. There is exactly one JSONL value for each chat. */
export const ENGINE_CHAT_STORAGE_PREFIX = 'chats/';
export const ENGINE_CHAT_LOCK_NAME = 'chats';
export const MAX_ENGINE_CHAT_TITLE_LENGTH = 200;

const CHAT_FILE_SUFFIX = '.jsonl';
const DEFAULT_CHAT_TITLE = 'New chat';

export type PluginEngineChatStorageOptions = {
  /** Exact active Logseq graph name; the name itself is never put in a storage key. */
  graph: string;
  locks?: WebLocksNavigatorLike;
  /** Test-only injection; production uses browser Web Crypto and fails closed without it. */
  digest?: DigestPort;
};

type Journal = {
  meta: Omit<EngineChatMetadata, 'messageCount'>;
  messages: EngineChatMessage[];
};

type JournalHeader = Omit<EngineChatMetadata, 'messageCount'> & {
  kind: 'meta';
};

type JournalMessage = EngineChatMessage & {
  kind: 'message';
};

function invalidJournal(detail: string): Error {
  return new Error(`invalid engine chat journal: ${detail}`);
}

function assertJournal(condition: unknown, detail: string): asserts condition {
  if (!condition) throw invalidJournal(detail);
}

function hasExactKeys(value: Record<string, unknown>, expected: readonly string[]): boolean {
  const keys = Object.keys(value);
  return keys.length === expected.length && keys.every((key) => expected.includes(key));
}

function isTimestamp(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0;
}

/**
 * Compatibility wrapper around the shared graph-state namespace. A graph name
 * never appears in a FileStorage key, and separate graphs cannot enumerate
 * one another's journals.
 */
export function pluginEngineChatGraphStorageScope(graph: string, digest?: DigestPort): Promise<string> {
  return pluginEngineGraphStorageScope(graph, digest);
}

/** IDs are lower-case UUIDs so they are stable FileStorage path segments. */
export function isEngineChatId(value: string): boolean {
  return isLowercaseUuid(value);
}

function assertChatId(value: unknown): asserts value is string {
  if (typeof value !== 'string' || !isEngineChatId(value)) throw new Error('invalid engine chat id');
}

function assertStoredChatId(value: unknown, detail: string): asserts value is string {
  assertJournal(typeof value === 'string' && isEngineChatId(value), detail);
}

function chatKey(id: string): string {
  assertChatId(id);
  return ENGINE_CHAT_STORAGE_PREFIX + id + CHAT_FILE_SUFFIX;
}

function idFromChatKey(key: string): string | null {
  const match = new RegExp(`^${ENGINE_CHAT_STORAGE_PREFIX}(${UUID_PATTERN})\\${CHAT_FILE_SUFFIX}$`).exec(key);
  return match?.[1] ?? null;
}

function cleanTitle(value: string | undefined): string {
  if (value !== undefined && typeof value !== 'string') throw new TypeError('engine chat title must be text');

  return (value ?? '').trim().slice(0, MAX_ENGINE_CHAT_TITLE_LENGTH) || DEFAULT_CHAT_TITLE;
}

function assertStoredTitle(value: unknown): asserts value is string {
  assertJournal(typeof value === 'string', 'metadata title is not text');
  assertJournal(cleanTitle(value) === value, 'metadata title is not normalized');
}

function assertStoredMessageText(value: unknown, detail: string): asserts value is string {
  assertJournal(typeof value === 'string', detail);
}

function assertMessageText(value: unknown): asserts value is string {
  if (typeof value !== 'string') throw new TypeError('engine chat message text must be text');
}

function timestampFrom(clock: () => number): number {
  const value = clock();
  if (!isTimestamp(value)) throw new Error('engine chat clock returned an invalid timestamp');

  return value;
}

function defaultCreateId(): string {
  const id = globalThis.crypto?.randomUUID?.();
  if (!id || !isEngineChatId(id)) throw new Error('secure UUID generation is unavailable for plugin-engine chats');

  return id;
}

function parseLine(line: string, number: number): Record<string, unknown> {
  try {
    const parsed: unknown = JSON.parse(line);
    if (!isRecord(parsed)) throw invalidJournal(`record ${number} is not an object`);

    return parsed;
  } catch (error) {
    if (error instanceof Error && error.message.startsWith('invalid engine chat journal:')) throw error;

    throw invalidJournal(`record ${number} is not valid JSON`);
  }
}

const MAX_CHAT_INSTRUCTIONS = 4_000;

/** Keys that a chat's header has only when it needs them. */
function optionalHeaderKeys({ instructions, project }: Record<string, unknown>): string[] {
  return [
    ...(typeof instructions === 'string' && instructions.length <= MAX_CHAT_INSTRUCTIONS ? ['instructions'] : []),
    ...(typeof project === 'string' && isLowercaseUuid(project) ? ['project'] : []),
  ];
}

function parseHeader(value: Record<string, unknown>, expectedId: string): Journal['meta'] {
  assertJournal(
    hasExactKeys(value, ['kind', 'version', 'id', 'title', 'createdAt', 'updatedAt', ...optionalHeaderKeys(value)]),
    'metadata has an unsupported shape',
  );
  assertJournal(value.kind === 'meta', 'first record is not metadata');
  assertJournal(value.version === ENGINE_CHAT_JOURNAL_VERSION, 'metadata version is unsupported');
  assertStoredChatId(value.id, 'metadata id is invalid');
  assertJournal(value.id === expectedId, 'metadata id does not match its storage key');
  assertStoredTitle(value.title);
  assertJournal(isTimestamp(value.createdAt), 'metadata createdAt is invalid');
  assertJournal(isTimestamp(value.updatedAt), 'metadata updatedAt is invalid');
  assertJournal(value.updatedAt >= value.createdAt, 'metadata updatedAt precedes createdAt');
  return {
    version: ENGINE_CHAT_JOURNAL_VERSION,
    id: value.id,
    title: value.title,
    ...(typeof value.instructions === 'string' ? { instructions: value.instructions } : {}),
    ...(typeof value.project === 'string' ? { project: value.project } : {}),
    createdAt: value.createdAt,
    updatedAt: value.updatedAt,
  };
}

/** Where a message sits in its journal. The header is line 1, so message 1 is on line 2. */
type MessagePosition = { sequence: number; meta: Journal['meta']; earlierIds: ReadonlySet<string> };

function parseMessage(
  value: Record<string, unknown>,
  { sequence, meta, earlierIds }: MessagePosition,
): EngineChatMessage {
  const line = sequence + 1;
  assertJournal(
    hasExactKeys(value, ['kind', 'version', 'id', 'sequence', 'role', 'text', 'createdAt']),
    `record ${line} has an unsupported shape`,
  );
  assertJournal(value.kind === 'message', `record ${line} is not a message`);
  assertJournal(value.version === ENGINE_CHAT_JOURNAL_VERSION, `record ${line} has an unsupported version`);
  assertStoredChatId(value.id, `record ${line} id is invalid`);
  assertJournal(!earlierIds.has(value.id), `record ${line} duplicates a message id`);
  assertJournal(value.sequence === sequence, `record ${line} has a non-contiguous sequence`);
  assertJournal(value.role === 'user' || value.role === 'assistant', `record ${line} has an invalid role`);
  assertStoredMessageText(value.text, `record ${line} text`);
  assertJournal(isTimestamp(value.createdAt), `record ${line} createdAt is invalid`);
  assertJournal(
    value.createdAt >= meta.createdAt && value.createdAt <= meta.updatedAt,
    `record ${line} timestamp is outside the journal range`,
  );
  return {
    version: ENGINE_CHAT_JOURNAL_VERSION,
    id: value.id,
    sequence,
    role: value.role,
    text: value.text,
    createdAt: value.createdAt,
  };
}

function parseJournal(serialized: string, expectedId: string): Journal {
  const lines = serialized.split('\n');
  if (lines.at(-1) === '') lines.pop();

  assertJournal(lines.length > 0, 'journal is empty');
  const first = lines[0];
  assertJournal(first !== undefined && first !== '', 'metadata is missing');
  const meta = parseHeader(parseLine(first, 1), expectedId);
  const ids = new Set<string>();
  const messages: EngineChatMessage[] = [];

  for (let index = 1; index < lines.length; index += 1) {
    const line = lines[index];
    assertJournal(line !== undefined && line !== '', `record ${index + 1} is blank`);
    const message = parseMessage(parseLine(line, index + 1), { sequence: index, meta, earlierIds: ids });
    ids.add(message.id);
    messages.push(message);
  }

  return { meta, messages };
}

type ChatChoices = Omit<EngineChatInput, 'text'>;

function assertChoices({ instructions, project }: ChatChoices): void {
  const isInstructionText = typeof instructions === 'string' && instructions.length <= MAX_CHAT_INSTRUCTIONS;
  if (instructions !== undefined && !isInstructionText) throw new TypeError('Invalid chat instructions');
  if (project && !isLowercaseUuid(project)) throw new TypeError('Invalid chat project');
}

function withChoices(meta: Journal['meta'], choices: ChatChoices): Journal['meta'] {
  const { instructions = meta.instructions, project } = choices;
  return {
    ...omitKeys(meta, ['instructions', 'project']),
    ...omitUndefined({
      instructions: instructions === '' ? undefined : instructions,
      project: (project === undefined ? meta.project : project) ?? undefined,
    }),
  };
}

function serializeJournal(journal: Journal): string {
  const header: JournalHeader = { kind: 'meta', ...journal.meta };
  const records = [
    JSON.stringify(header),
    ...journal.messages.map((message): string =>
      JSON.stringify({ kind: 'message', ...message } satisfies JournalMessage),
    ),
  ];
  const serialized = `${records.join('\n')}\n`;

  return serialized;
}

function metadataFor(journal: Journal): EngineChatMetadata {
  return { ...journal.meta, messageCount: journal.messages.length };
}

function chatFor(journal: Journal): EngineChat {
  return { meta: metadataFor(journal), messages: journal.messages.map((message) => ({ ...message })) };
}

/**
 * Durable, engine-only chats. A journal is a single FileStorage value so a
 * create, rename, append, or removal never needs a second mutable index. The
 * shared lock deliberately covers the whole chat collection: FileStorage has
 * only read-modify-write semantics and engine beta favors integrity over
 * parallel writes across two Logseq windows.
 */
export class EngineChatStore {
  readonly #storage: KeyValueStore;
  readonly #lock: ExclusiveLock;
  readonly #now: () => number;
  readonly #createId: () => string;

  constructor(options: EngineChatStoreOptions) {
    this.#storage = options.storage;
    this.#lock = options.lock;
    this.#now = options.now ?? Date.now;
    this.#createId = options.createId ?? defaultCreateId;
  }

  async create(title?: string): Promise<EngineChatMetadata> {
    const normalizedTitle = cleanTitle(title);
    return this.#lock.runExclusive(ENGINE_CHAT_LOCK_NAME, async () => {
      const id = this.#createId();
      assertChatId(id);
      const key = chatKey(id);
      if (await this.#storage.hasItem(key)) throw new Error('engine chat id already exists');

      const createdAt = timestampFrom(this.#now);
      const journal: Journal = {
        meta: { version: ENGINE_CHAT_JOURNAL_VERSION, id, title: normalizedTitle, createdAt, updatedAt: createdAt },
        messages: [],
      };
      await this.#write(journal);
      return metadataFor(journal);
    });
  }

  /** A new chat with this one's messages up to one reply, its instructions and its project. The original is only read. */
  async branch(id: string, replyId: string): Promise<EngineChatMetadata> {
    return this.#lock.runExclusive(ENGINE_CHAT_LOCK_NAME, async () => {
      const source = await this.#requireJournal(id);
      const messages = messagesThroughReply(source.messages, replyId);
      if (!messages) throw new Error('this chat has no such reply');

      const branchId = this.#createId();
      if (await this.#storage.hasItem(chatKey(branchId))) throw new Error('engine chat id already exists');

      // createdAt stays the original's: every message must lie between it and updatedAt.
      const updatedAt = Math.max(source.meta.updatedAt, timestampFrom(this.#now));
      const title = cleanTitle(branchTitle(source.meta.title));
      const journal: Journal = { meta: { ...source.meta, id: branchId, title, updatedAt }, messages };
      await this.#write(journal);
      return metadataFor(journal);
    });
  }

  async list(): Promise<EngineChatMetadata[]> {
    return this.#lock.runExclusive(ENGINE_CHAT_LOCK_NAME, async () => {
      const ids = await this.#chatIds();
      const chats: EngineChatMetadata[] = [];

      for (const id of ids) {
        // One damaged file must not take every other chat out of the list. Opening it still says what is wrong.
        const journal = await this.#read(id).catch(() => null);
        if (journal) chats.push(metadataFor(journal));
        else log.warn('a saved chat could not be read, so it is not listed', { id });
      }

      return chats.sort((first, second) => second.updatedAt - first.updatedAt || first.id.localeCompare(second.id));
    });
  }

  async read(id: string): Promise<EngineChat | null> {
    assertChatId(id);
    return this.#lock.runExclusive(ENGINE_CHAT_LOCK_NAME, async () => {
      const journal = await this.#read(id);
      return journal ? chatFor(journal) : null;
    });
  }

  async append(id: string, role: EngineChatRole, content: string | EngineChatInput): Promise<EngineChatMessage> {
    const { text, ...choices } = typeof content === 'string' ? { text: content } : content;
    assertChatId(id);
    if (role !== 'user' && role !== 'assistant') throw new TypeError('engine chat role must be user or assistant');

    assertChoices(choices);
    assertMessageText(text);
    return this.#lock.runExclusive(ENGINE_CHAT_LOCK_NAME, async () => {
      const journal = await this.#requireJournal(id);

      const messageId = this.#createId();
      assertChatId(messageId);

      if (journal.messages.some((message) => message.id === messageId)) {
        throw new Error('engine chat message id already exists');
      }

      const createdAt = timestampFrom(this.#now);
      const message: EngineChatMessage = {
        version: ENGINE_CHAT_JOURNAL_VERSION,
        id: messageId,
        sequence: journal.messages.length + 1,
        role,
        text,
        createdAt,
      };

      if (role === 'user') journal.meta = withChoices(journal.meta, choices);

      journal.messages.push(message);
      journal.meta.updatedAt = Math.max(journal.meta.updatedAt, createdAt);
      await this.#write(journal);
      return { ...message };
    });
  }

  async remove(id: string): Promise<void> {
    assertChatId(id);
    await this.#lock.runExclusive(ENGINE_CHAT_LOCK_NAME, async () => {
      await this.#storage.removeItem(chatKey(id));
    });
  }

  async #chatIds(): Promise<string[]> {
    const ids = new Set<string>();

    for (const key of await this.#storage.allKeys()) {
      if (!key.startsWith(ENGINE_CHAT_STORAGE_PREFIX)) continue;

      const id = idFromChatKey(key);
      if (!id) throw invalidJournal('chat storage key has an unsupported shape');
      if (ids.has(id)) throw invalidJournal('chat storage has duplicate keys');

      ids.add(id);
    }

    return [...ids];
  }

  async #read(id: string): Promise<Journal | null> {
    const serialized = await this.#storage.getItem(chatKey(id));
    if (serialized === undefined) return null;
    if (typeof serialized !== 'string') throw invalidJournal('journal is not text');

    return parseJournal(serialized, id);
  }

  async #requireJournal(id: string): Promise<Journal> {
    const journal = await this.#read(id);
    if (!journal) throw new Error('engine chat not found');

    return journal;
  }

  #write(journal: Journal): Promise<void> {
    return this.#storage.setItem(chatKey(journal.meta.id), serializeJournal(journal));
  }
}

/**
 * The only production construction path: state stays in an opaque per-graph
 * namespace below engine-v1, and a missing browser Web Locks implementation
 * disables engine chats rather than falling back to a tab-local mutex.
 */
export async function createPluginEngineChatStore(
  storage: FileStorageLike,
  options: PluginEngineChatStorageOptions,
): Promise<EngineChatStore> {
  if (!options || typeof options !== 'object') {
    throw new Error('plugin-engine chat storage requires graph-scoping options');
  }

  const lock = createWebExclusiveLock(options.locks);
  const scope = await pluginEngineChatGraphStorageScope(options.graph, options.digest);
  return new EngineChatStore({ storage: new ScopedFileStorage(storage, scope), lock });
}
