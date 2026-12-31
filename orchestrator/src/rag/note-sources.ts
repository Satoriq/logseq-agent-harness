import { ToolInputError } from '../../../core/src/tools/tool-contracts.ts';
import { TOOL_ERROR } from '../../../core/src/tools/tool-errors.ts';
import type { ProjectAccess, SearchReview } from '../../../core/src/contracts/tool.ts';
import type { ProjectMembers } from '../../../core/src/projects/project-members.ts';
import type { SearchScope } from '../../../core/src/tools/search-scope.ts';
import {
  EXCLUDED_NOTE_PAGES,
  PAGES_WITHHELD_FROM_CHATS,
  PANEL_ONLY_PAGES,
} from '../../../core/src/contracts/chat-memory.ts';
import { createHash } from 'node:crypto';
import { RagChunker } from '../../../core/src/rag/rag-chunker.ts';
import type { RagChunkerOptions, RagSource } from '../../../core/src/rag/rag-chunker.ts';
import { guardedRead } from '../../../core/src/tools/graph-read-guard.ts';
import type { GraphPort } from '../../../core/src/contracts/graph-port.ts';
import type { GNode, PropertyInfo } from '../../../core/src/graph/graph-entities.ts';
import type { Locality } from '../chats/chat-store/index.ts';
import type { Policy } from '../policy/privacy-policy/index.ts';
import { neighbourWriter } from './neighbour-notes.ts';
import type { FoundBlock, NeighbourNotes } from './neighbour-notes.ts';
import type { FoundLimits } from '../../../core/src/contracts/search-settings.ts';
import { MAX_FOUND_CHAT_ANSWERS, MAX_FOUND_NOTES } from '../../../core/src/contracts/found-notes.ts';
import { chatsOfProject, findsPastChats } from '../../../core/src/tools/past-chat-access.ts';
import { isInChats, isOnChatPage } from '../../../core/src/rag/past-chat-notes.ts';
import { EMPTY_NOTE_CONTEXT } from './note-sources-constants.ts';
import { ANSWERS_TO_QUESTIONS_CHARACTERS, chatAnswerRoom, NO_PAST_CHATS, readPastChats } from './past-chat-sources.ts';
import type { FoundPastChats, RenderedPiece, SavedChatFinder } from './past-chat-sources.ts';

const REFS_PER_READ = 200;
const NUMBERED_MARKER = /^\[\d+\]/u;
const FIRST_SOURCE_MARKER = /^\[1\]/gmu;

export type { RagSource } from '../../../core/src/rag/rag-chunker.ts';

/** Blocks the panel's note index found: ids and fragment numbers, never text. */
export type NoteRef = { uuid: string; ordinal: number };

/** Live, privacy-filtered note text for one model, rendered from refs. */
export type NoteContext = {
  text: string;
  sources: RagSource[];
  /** The ids each source's text came from, its folded-in children included. */
  sentUuidsBySource: string[][];
  sentUuids: string[];
};

/** About 3,000 tokens of found notes per message or search, as before. */
export const NOTE_CONTEXT_CHARACTERS = 9_000;

/** The chunker never makes a useful piece smaller than this. */
const MIN_PIECE_CHARACTERS = 240;

const SOURCE_SEPARATOR = '\n\n';
/** A source is numbered once it is added, and [12] is longer than [1]. */
const NUMBER_CHARACTERS = 2;

export type NoteSourcesOptions = {
  reader: GraphPort<GNode, PropertyInfo>;
  policy: Policy;
  ensureGraph: () => Promise<void>;
  maxCharacters?: number;
  /** Pages a connected app never gets (default PANEL_ONLY_PAGES). */
  panelOnlyPages?: readonly string[];
  /** Without it no search finds a past chat. */
  savedChats?: SavedChatFinder;
  /** How many of the AI's answers in past chats one search may add (default MAX_FOUND_CHAT_ANSWERS). */
  maxChatAnswers?: () => Promise<number>;
};

/** Who reads the found notes. `client` is the connected app, if it isn't a panel chat. */
export type NoteRecipient = {
  searchScope?: SearchScope | undefined;
  locality: Locality;
  client?: string;
  signal?: AbortSignal;
  project?: ProjectAccess | undefined;
  chatId?: string;
  /** Who finds past chats is decided in core/src/tools/past-chat-access.ts. */
  isPanelChat?: boolean;
  /** Such an app gets the pages that a panel chat gets. */
  readsLikeChat?: boolean;
  /** See ToolContext for both. */
  ownChats?: () => Promise<ReadonlySet<string>>;
  readsChats?: boolean | undefined;
  /** The chat's own numbers for one search. */
  searchLimits?: FoundLimits | undefined;
  toolChars?: number | undefined;
};

function isKeptFromPanelPages({ client, readsLikeChat }: NoteRecipient): boolean {
  return client !== undefined && readsLikeChat !== true;
}

/**
 * The Orchestrator keeps no note index of its own: the panel's browser index finds
 * blocks and sends their ids. This re-reads each one from Logseq now and
 * renders it through the privacy view of the model that will read it, so a
 * stale or hostile ref can never show a note that model may not see.
 */
export class NoteSources {
  readonly #options: NoteSourcesOptions;
  readonly #chunkers = new Map<string, RagChunker>();

  constructor(options: NoteSourcesOptions) {
    this.#options = options;
  }

  #chunker(recipient: NoteRecipient, members: ProjectMembers | undefined): RagChunker {
    // What belongs to a project can change between two searches.
    if (recipient.project?.isLimit) return this.#newChunker(recipient, members);

    const { locality } = recipient;
    const key = isKeptFromPanelPages(recipient) ? `${locality} app` : locality;
    const chunker = this.#chunkers.get(key) ?? this.#newChunker(recipient);
    this.#chunkers.set(key, chunker);
    return chunker;
  }

  #newChunker(recipient: NoteRecipient, limit?: ProjectMembers): RagChunker {
    const { locality } = recipient;
    const withheldPages = isKeptFromPanelPages(recipient) ? this.#pagesKeptFromApps() : EXCLUDED_NOTE_PAGES;
    return this.#chunkerWith({ locality, limit, withheldPages });
  }

  #chunkerWith(options: Omit<RagChunkerOptions, 'hash'>): RagChunker {
    return new RagChunker(
      {
        reader: this.#options.reader,
        policy: this.#options.policy,
        ensureGraph: this.#options.ensureGraph,
        propertyMode: 'values',
      },
      { ...options, hash: (text) => createHash('sha256').update(text).digest('hex') },
    );
  }

  /** Reuse page reads only within this guarded render. A subsequent request always reads live data. */
  #nodeLookup(sources: readonly GNode[]) {
    const byUuid = new Map(sources.map((node) => [node.uuid?.toLowerCase(), node]));
    const pages = new Map<number, GNode[]>();

    return async (uuid: string): Promise<LiveBlock | null> => {
      const source = byUuid.get(uuid);
      if (!source) return null;
      if (source.pageId === null) return { block: source, children: [], siblings: [] };

      const page = pages.get(source.pageId) ?? (await this.#options.reader.pageBlocksWithChains(source.pageId));
      pages.set(source.pageId, page);
      const live = page.find((node) => node.id === source.id && node.uuid?.toLowerCase() === uuid);
      if (!live) return null;

      return {
        block: live,
        children: page.filter((node) => node.parentId === live.id),
        siblings: page.filter((node) => node.parentId === live.parentId && node.id !== live.id),
      };
    };
  }

  /** The block that starts the saved copy of the chat that asks, so that its own messages take no note's place. */
  async ownChat(recipient: NoteRecipient): Promise<string | undefined> {
    return findsPastChats(recipient) ? this.#options.savedChats?.own(recipient.chatId) : undefined;
  }

  /** Renders refs in their order until the budget is full. Hidden or deleted blocks are skipped. */
  async render(
    refs: readonly NoteRef[],
    recipient: NoteRecipient,
    filter?: { query: string; review: SearchReview | undefined },
  ): Promise<NoteContext> {
    if (refs.length === 0 || recipient.signal?.aborted) return EMPTY_NOTE_CONTEXT;

    const draft = await guardedRead(this.#options, () => this.#renderRefs(refs, recipient));
    if (!draft) return EMPTY_NOTE_CONTEXT;
    if (!filter?.review || recipient.client) return draft.finish();

    const { reader, policy } = this.#options;
    const { graphRevision, graph } = reader;
    const { revision } = policy;

    const check = () => {
      recipient.signal?.throwIfAborted();

      if (graphRevision !== reader.graphRevision || graph !== reader.graph || revision !== policy.revision) {
        throw new ToolInputError(TOOL_ERROR.graphChanged);
      }
    };

    const keep = await filter.review({
      query: filter.query,
      sources: draft.candidates(),
      locality: recipient.locality,
      signal: recipient.signal,
      check,
    });
    check();
    return draft.finish(keep);
  }

  async #renderRefs(refs: readonly NoteRef[], recipient: NoteRecipient): Promise<NoteContextDraft | undefined> {
    const { signal, searchLimits } = recipient;
    const unique = firstOrdinals(refs);
    const draft = new NoteContextDraft(this.#noteRoom(recipient, unique.size));
    const members = await recipient.project?.members();
    const chunker = this.#chunker(recipient, members);
    const isWanted = (node: GNode) => chunker.inScope(node, recipient.searchScope) && (members?.has(node) ?? true);
    const found = await this.#readRefs([...unique.keys()], signal);
    // The page with the chats can be very long, so it is never read as a whole for a few of its blocks.
    const lookUp = this.#nodeLookup(found.filter((node) => !isOnChatPage(node)));
    const chats = await this.#pastChats({ found, ordinals: unique, recipient });
    const added: LiveBlock[] = [];

    for (const [uuid, ordinal] of unique) {
      if (signal?.aborted) return undefined;
      if (draft.remaining < MIN_PIECE_CHARACTERS) break;

      if (chats.has(uuid)) {
        await addPastChat(draft, chats, uuid);
        continue;
      }

      const live = await lookUp(uuid);
      if (!live || !isWanted(live.block)) continue;

      const nodes = [live.block, ...live.children];
      const isAdded = draft.add(await chunker.render(nodes, draft.remaining, new Map([[uuid, ordinal]])));
      if (isAdded) added.push({ ...live, siblings: live.siblings.filter(isWanted) });
    }

    // Last, so that a neighbour never takes the room of a note that was found.
    const session = { dependencies: this.#options, collector: chunker.collector() };
    draft.addNeighbours(await neighbourWriter(session, added));
    await this.#addChatAnswers(draft, chats, searchLimits);
    return draft;
  }

  /** Break large result sets into bounded graph queries while preserving every reference. */
  async #readRefs(uuids: string[], signal?: AbortSignal) {
    const nodes: GNode[] = [];

    for (let start = 0; start < uuids.length; start += REFS_PER_READ) {
      if (signal?.aborted) break;

      nodes.push(...(await this.#options.reader.byUuids(uuids.slice(start, start + REFS_PER_READ))));
    }

    return nodes;
  }

  /** A chat that asks for more notes gets the same room for each of them. */
  #noteRoom({ searchLimits: limits, toolChars }: NoteRecipient, returned: number): number {
    const notes =
      limits?.hybridWords !== undefined || limits?.hybridVectors !== undefined
        ? returned
        : (limits?.notes ?? MAX_FOUND_NOTES);
    const room = Math.round(NOTE_CONTEXT_CHARACTERS * Math.max(1, notes / MAX_FOUND_NOTES));
    return Math.min(this.#options.maxCharacters ?? room, toolChars ?? Infinity);
  }

  /** The found blocks of saved chats: none for a reader that may not find them. */
  async #pastChats({ found, ordinals, recipient }: ChatRefs): Promise<FoundPastChats> {
    const { savedChats, reader } = this.#options;
    if (!savedChats || !findsPastChats(recipient)) return NO_PAST_CHATS;

    const ofProject = await chatsOfProject(recipient);
    const chunker = this.#chatChunker(recipient, ofProject);
    const byUuid = new Map(found.map((node) => [node.uuid?.toLowerCase(), node]));
    const nodes = [...ordinals.keys()]
      .flatMap((uuid) => byUuid.get(uuid) ?? [])
      .filter((node) => (ofProject ? isInChats(node, ofProject) : isOnChatPage(node)))
      .filter((node) => chunker.inScope(node, recipient.searchScope));
    if (nodes.length === 0) return NO_PAST_CHATS;

    const saved = await savedChats.others(recipient.chatId);
    return readPastChats({ nodes, saved, chunker, ordinals, byUuids: (uuids) => reader.byUuids(uuids) });
  }

  /** A chat can link to other chats and to the memory. An app that is tied to a project gets no title of those. */
  #chatChunker(recipient: NoteRecipient, chats: ReadonlySet<string> | undefined): RagChunker {
    const { locality } = recipient;

    if (!isKeptFromPanelPages(recipient)) {
      return this.#chunkerWith({ locality, withheldPages: PAGES_WITHHELD_FROM_CHATS });
    }

    return this.#chunkerWith({ locality, withheldPages: this.#pagesKeptFromApps(), chats });
  }

  #pagesKeptFromApps(): readonly string[] {
    return [...EXCLUDED_NOTE_PAGES, ...(this.#options.panelOnlyPages ?? PANEL_ONLY_PAGES)];
  }

  /** After the notes and in their own room: an old answer never takes the place of a note. */
  async #addChatAnswers(target: NoteContextDraft, chats: FoundPastChats, limits?: FoundLimits): Promise<void> {
    const draft = target;
    const wanted = chats.answers.filter((uuid) => !draft.has(uuid));
    if (wanted.length === 0) return;

    let left = limits?.chatAnswers ?? (await this.#options.maxChatAnswers?.()) ?? MAX_FOUND_CHAT_ANSWERS;
    draft.makeRoom(chatAnswerRoom(left));

    for (const uuid of wanted) {
      if (left === 0) return;

      const answer = await chats.answer(uuid);
      if (answer && draft.add(answer)) left -= 1;
    }
  }
}

/** A summary or a message of the user, among the notes and as one of them. The answers come later. */
async function addPastChat(draft: NoteContextDraft, chats: FoundPastChats, uuid: string): Promise<void> {
  const piece = draft.has(uuid) ? null : await chats.besideNotes(uuid, draft.remaining);
  if (!piece || !draft.add(piece)) return;

  const answer = await chats.answerTo(uuid);
  if (answer) draft.addAnswer(answer);
}

type ChatRefs = { found: readonly GNode[]; ordinals: ReadonlyMap<string, number>; recipient: NoteRecipient };

/** A found block as it is in the graph now. */
type LiveBlock = FoundBlock & { children: GNode[] };

/** Each found block once, with the fragment it was first found by. */
function firstOrdinals(refs: readonly NoteRef[]): Map<string, number> {
  const ordinals = new Map<string, number>();

  for (const ref of refs) {
    const uuid = ref.uuid.toLowerCase();
    if (!ordinals.has(uuid)) ordinals.set(uuid, ref.ordinal);
  }

  return ordinals;
}

/** Joins rendered sources within the character budget, numbering them in the combined text. */
class NoteContextDraft {
  #maximum: number;
  #used = 0;
  readonly #sources: RagSource[] = [];
  readonly #sentUuidsBySource: string[][] = [];
  readonly #texts: string[] = [];
  /** What the answers after found questions may still take, on top of the notes. */
  #answerRoom = ANSWERS_TO_QUESTIONS_CHARACTERS;

  constructor(maximum: number) {
    this.#maximum = maximum;
  }

  get #separator(): string {
    return this.#texts.length === 0 ? '' : SOURCE_SEPARATOR;
  }

  get #text(): string {
    return this.#texts.join(SOURCE_SEPARATOR);
  }

  get remaining(): number {
    return this.#maximum - this.#used - this.#separator.length;
  }

  /** What is added from now on has this much room, however much there is already. */
  makeRoom(characters: number): void {
    this.#maximum = this.#used + this.#separator.length + characters;
  }

  has(uuid: string): boolean {
    return this.#sentUuidsBySource.some((uuids) => uuids.includes(uuid));
  }

  /** Adds the answer after a found question. It leaves the notes as much room as they had. */
  addAnswer(answer: RenderedPiece): void {
    const size = answer.text.length + SOURCE_SEPARATOR.length + NUMBER_CHARACTERS;
    if (size > this.#answerRoom) return;

    this.#maximum += size;
    if (this.add(answer)) this.#answerRoom -= size;
    else this.#maximum -= size;
  }

  /** Adds one rendered source. One that is empty, or no longer fits once numbered, is left out. */
  add(rendered: RenderedPiece): boolean {
    if (rendered.text === '' || rendered.sources.length === 0) return false;

    const numbered = rendered.text.replace(FIRST_SOURCE_MARKER, `[${this.#sources.length + 1}]`);
    if (numbered.length > this.remaining) return false;

    this.#used += this.#separator.length + numbered.length;
    this.#texts.push(numbered);
    this.#sources.push(...rendered.sources);
    this.#sentUuidsBySource.push(...rendered.sentUuidsBySource.map((uuids) => [...uuids]));
    return true;
  }

  /** Puts the neighbours of each source under it, as far as there is room. A block is never shown twice. */
  addNeighbours(write: (uuid: string, shown: ReadonlySet<string>) => NeighbourNotes | null): void {
    const shown = new Set(this.#sentUuidsBySource.flat());

    for (const [index, { uuid }] of this.#sources.entries()) {
      const neighbours = write(uuid, shown);
      if (!neighbours || neighbours.text.length > this.remaining) continue;

      this.#used += SOURCE_SEPARATOR.length + neighbours.text.length;
      this.#texts[index] += `${SOURCE_SEPARATOR}${neighbours.text}`;
      this.#sentUuidsBySource[index]?.push(...neighbours.uuids);
      for (const each of neighbours.uuids) shown.add(each);
    }
  }

  candidates() {
    return this.#texts.map((text, index) => ({ text, uuids: this.#sentUuidsBySource[index] ?? [] }));
  }

  finish(keep?: ReadonlySet<number>): NoteContext {
    if (keep) {
      const selected = new NoteContextDraft(Infinity);

      for (const [i, source] of this.#sources.entries()) {
        if (!keep.has(i + 1)) continue;

        const text = this.#texts[i]?.replace(NUMBERED_MARKER, '[1]') ?? '';
        selected.add({ text, sources: [source], sentUuidsBySource: [this.#sentUuidsBySource[i] ?? []], sentUuids: [] });
      }

      return selected.finish();
    }

    if (this.#text === '') return EMPTY_NOTE_CONTEXT;

    return {
      text: this.#text,
      sources: this.#sources,
      sentUuidsBySource: this.#sentUuidsBySource,
      sentUuids: [...new Set(this.#sentUuidsBySource.flat())],
    };
  }
}
