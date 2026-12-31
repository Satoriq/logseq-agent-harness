import { readFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import type { MemoryCard } from '../../../../core/src/contracts/chat-memory.ts';
import type { ModelChoice } from '../../../../core/src/contracts/orchestrator-settings.ts';
import { writeFileAtomic } from '../../configuration/orchestrator-configuration/index.ts';
import type { DataPaths } from '../../configuration/orchestrator-configuration/index.ts';
import type { StoredMessage } from '../../chats/chat-store/index.ts';
import { audienceLookup } from '../../chats/chat-store/index.ts';
import { compileBannedTerms, matchedTerms } from '../../../../core/src/policy/banned-words.ts';
import { isRecord } from '../../../../core/src/shared/guards.ts';
import { inertGraphText } from '../../../../core/src/shared/inert-text.ts';

export const TOPIC_BUDGET = 400;
export const MAX_TRIES = 3;
export const IDLE_MS = 1_800_000;
const WORD_SEPARATOR = /\s+/u;
const MIN_INERT_CHARS = 4000;
export type Scope = 'cloud' | 'local';
export type Line = { id: string; text: string; topic: string; local: boolean };
export type Edit = { kind: 'add' | 'update' | 'remove'; id: string; text: string; topic: string; quote: string };
export type Change = { replace: string[]; text: string };
/** Something for the page of the chat's project. */
export type ProjectRecordEdit = { kind: string; text: string; why: string };
export type Result = {
  sentence: string;
  summary: string;
  topics: Change[];
  suggestions: Edit[];
  records?: ProjectRecordEdit[];
};
export type Card = MemoryCard & {
  chat: string;
  target: string;
  hash: string;
  source: Scope;
  lines?: Line[];
  size?: number;
  /** It goes on this project's page, not into AI Memory. */
  project?: { uuid: string; kind: string; why: string };
};
export type Entry = {
  id: string;
  graph: string;
  at: number;
  choice: ModelChoice;
  end: boolean;
  /** The one early archive was requested, even if a new turn interrupted it. */
  switched?: boolean;
  tries: number;
  count: number;
  blocks: string[];
  root?: string;
  summary?: string;
  full?: string;
  pending?: Result;
  revision?: string;
  done?: string;
  deleted?: boolean;
  retained?: boolean;
  local?: boolean;
  recover?: boolean;
  previous?: string;
  policy?: string;
  prefix?: string;
  /** The project the chat belonged to when it was saved. */
  project?: string;
  /** The chat's line on that project's page. */
  line?: { uuid: string; project: string };
};
export type Book = {
  graph: string;
  heading?: string;
  owners: Record<string, string[]>;
  denied: { text: string; local: boolean }[];
  defer?: number;
  compactHash?: string;
};
export type State = { entries: Entry[]; books: Book[] };

export function hash(value: unknown) {
  return createHash('sha256').update(JSON.stringify(value)).digest('hex');
}

export function count(text: string) {
  return text.trim().split(WORD_SEPARATOR).filter(Boolean).length;
}

export function clean(text: string) {
  if (!text.trim()) return '';

  return inertGraphText(text, Math.max(MIN_INERT_CHARS, text.length * 2)).trim();
}

export function checkWords(words: string[]) {
  const terms = compileBannedTerms(words);
  return (text: string) => matchedTerms(text, terms).length > 0;
}

export function conversation(messages: StoredMessage[]) {
  const lookup = audienceLookup(messages);
  return {
    local: messages.some((message) => lookup(message).locality !== 'cloud'),
    data: messages.map((message) => ({
      role: message.role,
      at: message.ts,
      ...(message.meta?.provider ? { provider: message.meta.provider } : {}),
      ...(message.meta?.model ? { model: message.meta.model } : {}),
      text: message.parts
        .map((part) => {
          if (part.type === 'text') return part.text;
          if ('name' in part) return `[${part.name}]`;

          return '';
        })
        .join('\n'),
    })),
  };
}

export function forbidden(messages: StoredMessage[], title: string, blocked: (text: string) => boolean) {
  return (
    blocked(title) ||
    messages.some((m) =>
      m.parts.some(
        (part) =>
          ('name' in part && blocked(part.name)) ||
          ('text' in part && blocked(part.text)) ||
          ('content' in part && blocked(part.content)),
      ),
    )
  );
}

async function read(path: string, fallback: unknown): Promise<unknown> {
  try {
    return JSON.parse(await readFile(path, 'utf8'));
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return fallback;

    throw error;
  }
}

export class Journal {
  state: State = { entries: [], books: [] };
  cards: Card[] = [];
  paths: DataPaths;
  ready: Promise<void>;
  #tail = Promise.resolve();
  constructor(paths: DataPaths) {
    this.paths = paths;
    this.ready = this.load();
    void this.ready.catch(() => undefined);
  }
  async load() {
    const data = await read(this.paths.chatMemory, this.state);
    const cards = await read(this.paths.memorySuggestions, []);

    if (
      !isRecord(data) ||
      !Array.isArray(data.entries) ||
      !Array.isArray(data.books) ||
      !Array.isArray(cards) ||
      !data.entries.every(
        (record) =>
          isRecord(record) &&
          typeof record.id === 'string' &&
          typeof record.graph === 'string' &&
          Array.isArray(record.blocks),
      ) ||
      !data.books.every(
        (record) =>
          isRecord(record) &&
          typeof record.graph === 'string' &&
          isRecord(record.owners) &&
          Array.isArray(record.denied),
      ) ||
      !cards.every(
        (record) =>
          isRecord(record) &&
          typeof record.id === 'string' &&
          typeof record.graph === 'string' &&
          typeof record.hash === 'string',
      )
    ) {
      throw new Error('Invalid memory state');
    }

    this.state = data as State;
    this.cards = cards as Card[];
  }
  book(graph: string) {
    let book = this.state.books.find((b) => b.graph === graph);

    if (!book) {
      book = { graph, owners: {}, denied: [] };
      this.state.books.push(book);
    }

    return book;
  }
  save() {
    const updated = this.#tail.then(async () => {
      await this.ready;
      await writeFileAtomic(this.paths.chatMemory, JSON.stringify(this.state));
      await writeFileAtomic(this.paths.memorySuggestions, JSON.stringify(this.cards));
    });
    this.#tail = updated.catch(() => undefined);
    return updated;
  }
}
