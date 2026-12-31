import { readFile, unlink } from 'node:fs/promises';
import type { ForgetCopy, ForgetPreview } from '../../../core/src/contracts/forget.ts';
import { isPage } from '../../../core/src/graph/graph-entities.ts';
import type { GNode } from '../../../core/src/graph/graph-entities.ts';
import { WHITESPACE_RUN } from '../../../core/src/shared/text-patterns.ts';
import type { ChatMeta, ChatStore } from '../chats/chat-store/index.ts';
import type { Archive } from './chat-memory/graph.ts';
import type { Card } from './chat-memory/state.ts';

/**
 * Forgets one decision, preference or other note for good. The block and the suggestions made from it always go.
 * Copies elsewhere are listed, and the user chooses for each: a chat can hold more than that one sentence.
 */

const CHAT_PREFIX = 'chat:';
/** The page "AI chats memory" keeps some chats that were deleted here. */
const ARCHIVE_PREFIX = 'archive:';
const OTHER_COPY = {
  refused: { id: 'refused', kind: 'refused' },
  backup: { id: 'backup', kind: 'backup' },
} as const satisfies Record<string, ForgetCopy>;
const TOOL = 'forget_note';
/** Shorter words are in half of all chats and would list copies that aren't any. */
const MIN_COPY_CHARACTERS = 8;

export type ForgetDeps = {
  archive: () => Promise<Archive>;
  store: Pick<ChatStore, 'list' | 'messages'>;
  deleteChat: (id: string) => Promise<void>;
  /** Investigations that quote a note. */
  findings?: {
    count: (uuids: readonly string[]) => Promise<number>;
    drop: (uuids: readonly string[]) => Promise<void>;
  };
  /** Sentences of pinned answers that rest on these notes. */
  dropPinned?: (uuids: readonly string[]) => Promise<void>;
  /** The suggestions changed, so the panel must ask again. */
  onChange: () => void;
};

function plain(text: string): string {
  return text.replace(WHITESPACE_RUN, ' ').trim().toLowerCase();
}

export class NoteForgetter {
  readonly #dependencies: ForgetDeps;

  constructor(dependencies: ForgetDeps) {
    this.#dependencies = dependencies;
  }

  /** Null when there is no such block. Nothing is changed. */
  async preview(uuid: string): Promise<ForgetPreview | null> {
    const archive = await this.#dependencies.archive();
    const node = await this.#block(archive, uuid);
    if (!node) return null;

    const under = await idsUnder(archive, node.id);
    return {
      text: node.title,
      children: under.length,
      suggestions: archive.journal.cards.filter((card) => isAbout(card, node)).length,
      findings: (await this.#dependencies.findings?.count(await uuidsOf(archive, [node.id, ...under]))) ?? 0,
      copies: await this.#copies(archive, node),
    };
  }

  /** Removes the block first: if Logseq refuses that, every copy is still there and nothing is half forgotten. */
  async forget(uuid: string, chosen: readonly string[]): Promise<boolean> {
    const archive = await this.#dependencies.archive();
    const node = await this.#block(archive, uuid);
    if (!node) return false;

    const copies = (await this.#copies(archive, node)).filter(({ id }) => chosen.includes(id));
    // Read now: once the block is gone, nothing says what was under it.
    const uuids = await uuidsOf(archive, [node.id, ...(await idsUnder(archive, node.id))]);
    const writer = await archive.guard();
    await writer.apply(['remove', 'block'], { uuid });
    await archive.dependencies.audit?.record({
      kind: 'write',
      chatId: 'orchestrator',
      tool: TOOL,
      targetUuids: [uuid],
    });

    const { journal } = archive;
    journal.cards = journal.cards.filter((card) => !isAbout(card, node));
    await this.#dependencies.findings?.drop(uuids);
    await this.#dependencies.dropPinned?.(uuids);
    for (const copy of copies) await this.#dropCopy(archive, node, copy);

    await journal.save();
    this.#dependencies.onChange();
    return true;
  }

  async #block({ dependencies }: Archive, uuid: string): Promise<GNode | null> {
    await dependencies.ensureGraph();
    const [node] = await dependencies.reader.byUuids([uuid]);
    return node && !isPage(node) && node.createdFromProperty === null ? node : null;
  }

  async #copies(archive: Archive, node: GNode): Promise<ForgetCopy[]> {
    const chats = await this.#chatsWith(node);
    const archived = await this.#archivedWith(archive, node);
    const isRefused = archive.book.denied.some(({ text }) => plain(text) === plain(node.title));
    const isBackedUp = plain(await backupText(archive)).includes(plain(JSON.stringify(node.title).slice(1, -1)));
    const copies: ForgetCopy[] = chats.map(({ id, title }) => ({ id: `${CHAT_PREFIX}${id}`, kind: 'chat', title }));
    return [
      ...copies,
      ...archived,
      ...(isRefused ? [OTHER_COPY.refused] : []),
      ...(isBackedUp ? [OTHER_COPY.backup] : []),
    ];
  }

  /** The chats whose AI wrote the note, and those that hold its words. */
  async #chatsWith({ uuid, title }: GNode): Promise<ChatMeta[]> {
    const words = plain(title);
    const found: ChatMeta[] = [];

    for (const chat of await this.#dependencies.store.list()) {
      if (chat.aiCreated?.includes(uuid?.toLowerCase() ?? '')) found.push(chat);
      else if (words.length >= MIN_COPY_CHARACTERS) {
        const messages = await this.#dependencies.store.messages(chat.id);
        const isInside = messages.some(({ parts }) =>
          parts.some((part) => 'text' in part && plain(part.text).includes(words)),
        );
        if (isInside) found.push(chat);
      }
    }

    return found;
  }

  /** Chats that are deleted, but whose text the user kept in the graph. */
  async #archivedWith(archive: Archive, { title }: GNode): Promise<ForgetCopy[]> {
    const words = plain(title);
    if (words.length < MIN_COPY_CHARACTERS) return [];

    const stored = new Set((await this.#dependencies.store.list()).map(({ id }) => id));
    const copies: ForgetCopy[] = [];

    for (const { id, root, summary, blocks } of archive.entries().filter((entry) => !stored.has(entry.id))) {
      const uuids = [root, summary, ...blocks].filter((uuid): uuid is string => uuid !== undefined);
      const nodes = await archive.dependencies.reader.byUuids(uuids);
      if (!nodes.some((node) => plain(node.title).includes(words))) continue;

      const name = nodes.find((node) => node.uuid === root)?.title ?? '';
      copies.push({ id: `${ARCHIVE_PREFIX}${id}`, kind: 'chat', title: name });
    }

    return copies;
  }

  async #dropCopy(archive: Archive, node: GNode, { id, kind }: ForgetCopy): Promise<void> {
    const { book, journal } = archive;
    if (id.startsWith(ARCHIVE_PREFIX)) return removeArchived(archive, id.slice(ARCHIVE_PREFIX.length));
    if (kind === 'chat') return this.#dependencies.deleteChat(id.slice(CHAT_PREFIX.length));
    if (kind === OTHER_COPY.backup.kind) return unlink(journal.paths.memoryBackup).catch(() => undefined);

    book.denied = book.denied.filter(({ text }) => plain(text) !== plain(node.title));
  }
}

async function removeArchived(archive: Archive, chatId: string): Promise<void> {
  const entry = archive.entries().find(({ id }) => id === chatId);
  if (entry) await archive.remove(entry);
}

function isAbout(card: Card, { uuid, title }: GNode): boolean {
  if (card.kind === 'compact') return plain(`${card.before}\n${card.after}`).includes(plain(title));

  const words = plain(title);
  return (
    card.target.toLowerCase() === uuid?.toLowerCase() || plain(card.after) === words || plain(card.before) === words
  );
}

async function idsUnder({ dependencies: { reader } }: Archive, id: number): Promise<number[]> {
  const found: number[] = [];
  let level = [id];

  while (level.length > 0) {
    level = await reader.childIds(level, 'blocks');
    found.push(...level);
  }

  return found;
}

async function uuidsOf({ dependencies: { reader } }: Archive, ids: readonly number[]): Promise<string[]> {
  return (await reader.byIds(ids)).flatMap(({ uuid }) => uuid?.toLowerCase() ?? []);
}

function backupText({ journal }: Archive): Promise<string> {
  return readFile(journal.paths.memoryBackup, 'utf8').catch(() => '');
}
