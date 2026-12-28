import { MAX_FOUND_NOTES } from '../../../core/src/contracts/found-notes.ts';
import type { GNode } from '../../../core/src/graph/graph-entities.ts';
import { isUserMessage, pastChatBlock } from '../../../core/src/rag/past-chat-notes.ts';
import type { PastChatPart } from '../../../core/src/rag/past-chat-notes.ts';
import type { RagChunker } from '../../../core/src/rag/rag-chunker.ts';
import { EMPTY_NOTE_CONTEXT } from './note-sources-constants.ts';

/** One saved chat: its id for `read_past_chats`, its day, and the ids of its summary and of its messages in order. */
export type SavedChat = { id: string; day: string; summary: string; messages: readonly string[] };

/** By the id of the block that a chat starts with. */
export type SavedChats = ReadonlyMap<string, SavedChat>;

/** Null for a chat that belongs to no project, undefined when nobody knows any more: such a chat may be of any. */
export type SavedChatOwners = ReadonlyMap<string, string | null | undefined>;

/** The saved chats that a chat may find: finished ones, and never itself. */
export type SavedChatFinder = {
  others: (chatId: string) => Promise<SavedChats>;
  /** The block that this chat's own saved copy starts with, if it was saved before. */
  own: (chatId: string) => Promise<string | undefined>;
  /** The project of every saved chat, by the id of the block that the chat starts with, newest first. */
  owners: () => Promise<SavedChatOwners>;
};

/** One block of a chat, without its path and the line under it. */
const PIECE_CHARACTERS = 1_500;
const PIECE_WITH_LABELS_CHARACTERS = 2_000;
/** The answers after found questions come on top of the notes, so that they take the place of none. */
export const ANSWERS_TO_QUESTIONS_CHARACTERS = MAX_FOUND_NOTES * PIECE_WITH_LABELS_CHARACTERS;

/** The room for this many answers that were found themselves. */
export function chatAnswerRoom(answers: number): number {
  return answers * PIECE_WITH_LABELS_CHARACTERS;
}

/** Only what differs between chats. How to read more of one stands once, in the system prompt. */
const chatNote = ({ id, day }: SavedChat): string => `(past chat of ${day}, id "${id}")`;

type FoundChatBlock = { node: GNode; part: PastChatPart; chat: SavedChat };
export type RenderedPiece = Awaited<ReturnType<RagChunker['render']>>;

type PastChatWriter = {
  /** Writes through the reader's privacy view. */
  chunker: Pick<RagChunker, 'render'>;
  /** The fragment that each block was found by. */
  ordinals: ReadonlyMap<string, number>;
};

export type PastChatSearch = PastChatWriter & {
  /** The found blocks on the page with the chats, best first. */
  nodes: readonly GNode[];
  saved: SavedChats;
  byUuids: (uuids: string[]) => Promise<GNode[]>;
};

const idOf = ({ uuid }: GNode): string => uuid?.toLowerCase() ?? '';

function foundBlock(node: GNode, saved: SavedChats): FoundChatBlock | null {
  const place = pastChatBlock(node);
  const chat = place && saved.get(place.root);
  return chat ? { node, part: place.part, chat } : null;
}

/** What is shown with a found block: the message after a question, or the summary under the sentence about a chat. */
function relatedId({ node, part, chat }: FoundChatBlock): string | undefined {
  if (part === 'summary') return chat.summary.toLowerCase();
  if (part === 'answer') return undefined;

  const place = chat.messages.findIndex((id) => id.toLowerCase() === idOf(node));
  return place === -1 ? undefined : chat.messages[place + 1]?.toLowerCase();
}

/** The found blocks of saved chats, each written through the reader's privacy view. Hidden ones come out empty. */
export class FoundPastChats {
  readonly #search: PastChatWriter;
  readonly #found: ReadonlyMap<string, FoundChatBlock>;
  readonly #related: ReadonlyMap<string, GNode>;

  constructor(search: PastChatWriter, found: readonly FoundChatBlock[], related: readonly GNode[]) {
    this.#search = search;
    this.#found = new Map(found.map((each) => [idOf(each.node), each]));
    this.#related = new Map(related.map((node) => [idOf(node), node]));
  }

  has(uuid: string): boolean {
    return this.#found.has(uuid);
  }

  /** The found answers of the AI, best first. */
  get answers(): string[] {
    return [...this.#found].flatMap(([uuid, { part }]) => (part === 'answer' ? uuid : []));
  }

  /** A summary or a message of the user, in at most this many characters. Null for any other block. */
  async besideNotes(uuid: string, room: number): Promise<RenderedPiece | null> {
    const found = this.#found.get(uuid);
    if (!found || found.part === 'answer') return null;

    const summary = found.part === 'summary' ? this.#relatedTo(found) : undefined;
    const isUnder = summary?.parentId === found.node.id;
    return this.#write(found, isUnder ? [found.node, summary] : [found.node], room);
  }

  /** One found answer, by itself. */
  async answer(uuid: string): Promise<RenderedPiece | null> {
    const found = this.#found.get(uuid);
    return found?.part === 'answer' ? this.#write(found, [found.node]) : null;
  }

  /** The answer after a found question: its beginning, or the part of it that was found too. */
  async answerTo(uuid: string): Promise<RenderedPiece | null> {
    const question = this.#found.get(uuid);
    if (question?.part !== 'question') return null;

    const following = this.#relatedTo(question);
    // Two questions can stand in a row, when the first one was stopped.
    if (!following || following.parentId !== question.node.parentId || isUserMessage(following)) return null;

    return this.#render([following], PIECE_CHARACTERS);
  }

  #relatedTo(found: FoundChatBlock): GNode | undefined {
    return this.#related.get(relatedId(found) ?? '');
  }

  #render(nodes: readonly GNode[], room: number): Promise<RenderedPiece> {
    const { chunker, ordinals } = this.#search;
    const uuid = nodes[0] ? idOf(nodes[0]) : '';
    return chunker.render(nodes, Math.min(room, PIECE_CHARACTERS), new Map([[uuid, ordinals.get(uuid) ?? 0]]));
  }

  async #write({ chat }: FoundChatBlock, nodes: readonly GNode[], room = PIECE_CHARACTERS): Promise<RenderedPiece> {
    const piece = await this.#render(nodes, room);
    return piece.text === '' ? piece : { ...piece, text: `${piece.text}\n${chatNote(chat)}` };
  }
}

/** For a reader that gets no past chats, and for a search that found none. */
export const NO_PAST_CHATS = new FoundPastChats(
  { chunker: { render: () => Promise.resolve(EMPTY_NOTE_CONTEXT) }, ordinals: new Map() },
  [],
  [],
);

/** Reads what is shown next to the found blocks. */
export async function readPastChats({ nodes, saved, byUuids, ...writer }: PastChatSearch): Promise<FoundPastChats> {
  const found = nodes.flatMap((node) => foundBlock(node, saved) ?? []);
  const related = found.flatMap((each) => relatedId(each) ?? []);
  return new FoundPastChats(writer, found, related.length === 0 ? [] : await byUuids(related));
}
