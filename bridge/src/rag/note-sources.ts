import type { ProjectAccess } from '../../../core/src/contracts/tool.ts';
import type { ProjectMembers } from '../../../core/src/projects/project-members.ts';
import type { SearchScope } from '../../../core/src/tools/search-scope.ts';
import { EXCLUDED_NOTE_PAGES, PANEL_ONLY_PAGES } from '../../../core/src/contracts/chat-memory.ts';
import { createHash } from 'node:crypto';
import { RagChunker } from '../../../core/src/rag/rag-chunker.ts';
import type { RagSource } from '../../../core/src/rag/rag-chunker.ts';
import { guardedRead } from '../../../core/src/tools/graph-read-guard.ts';
import type { GraphPort } from '../../../core/src/contracts/graph-port.ts';
import type { GNode, PropertyInfo } from '../../../core/src/graph/graph-entities.ts';
import type { Locality } from '../chats/chat-store/index.ts';
import type { Policy } from '../policy/privacy-policy/index.ts';
import { neighbourWriter } from './neighbour-notes.ts';
import type { FoundBlock, NeighbourNotes } from './neighbour-notes.ts';
import { EMPTY_NOTE_CONTEXT } from './note-sources-constants.ts';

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

export type NoteSourcesOptions = {
  reader: GraphPort<GNode, PropertyInfo>;
  policy: Policy;
  ensureGraph: () => Promise<void>;
  maxCharacters?: number;
  /** Pages a connected app never gets (default PANEL_ONLY_PAGES). */
  panelOnlyPages?: readonly string[];
};

/** Who reads the found notes. `client` is the connected app, if it isn't a panel chat. */
export type NoteRecipient = {
  searchScope?: SearchScope | undefined;
  locality: Locality;
  client?: string;
  signal?: AbortSignal;
  project?: ProjectAccess | undefined;
};

/**
 * The Bridge keeps no note index of its own: the panel's browser index finds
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

    const { locality, client } = recipient;
    const key = client ? `${locality} app` : locality;
    const chunker = this.#chunkers.get(key) ?? this.#newChunker(recipient);
    this.#chunkers.set(key, chunker);
    return chunker;
  }

  #newChunker({ locality, client }: NoteRecipient, limit?: ProjectMembers): RagChunker {
    return new RagChunker(
      {
        reader: this.#options.reader,
        policy: this.#options.policy,
        ensureGraph: this.#options.ensureGraph,
        propertyMode: 'values',
      },
      {
        ...{ locality, limit },
        hash: (text) => createHash('sha256').update(text).digest('hex'),
        withheldPages: client
          ? [...EXCLUDED_NOTE_PAGES, ...(this.#options.panelOnlyPages ?? PANEL_ONLY_PAGES)]
          : EXCLUDED_NOTE_PAGES,
      },
    );
  }

  /** Reuse page reads only within this guarded render. A subsequent request always reads live data. */
  async #nodeLookup(uuids: string[]) {
    const sources = await this.#options.reader.byUuids(uuids);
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

  /** Renders refs in their order until the budget is full. Hidden or deleted blocks are skipped. */
  async render(refs: readonly NoteRef[], recipient: NoteRecipient): Promise<NoteContext> {
    if (refs.length === 0 || recipient.signal?.aborted) return EMPTY_NOTE_CONTEXT;

    return guardedRead(this.#options, () => this.#renderRefs(refs, recipient));
  }

  async #renderRefs(refs: readonly NoteRef[], recipient: NoteRecipient): Promise<NoteContext> {
    const { signal } = recipient;
    const draft = new NoteContextDraft(this.#options.maxCharacters ?? NOTE_CONTEXT_CHARACTERS);

    const unique = firstOrdinals(refs);
    const members = await recipient.project?.members();
    const chunker = this.#chunker(recipient, members);
    const isWanted = (node: GNode) => chunker.inScope(node, recipient.searchScope) && (members?.has(node) ?? true);
    const lookUp = await this.#nodeLookup([...unique.keys()]);
    const added: LiveBlock[] = [];

    for (const [uuid, ordinal] of unique) {
      if (signal?.aborted) return EMPTY_NOTE_CONTEXT;
      if (draft.remaining < MIN_PIECE_CHARACTERS) break;

      const live = await lookUp(uuid);
      if (!live || !isWanted(live.block)) continue;

      const nodes = [live.block, ...live.children];
      const isAdded = draft.add(await chunker.render(nodes, draft.remaining, new Map([[uuid, ordinal]])));
      if (isAdded) added.push({ ...live, siblings: live.siblings.filter(isWanted) });
    }

    // Last, so that a neighbour never takes the room of a note that was found.
    const session = { dependencies: this.#options, collector: chunker.collector() };
    draft.addNeighbours(await neighbourWriter(session, added));
    return draft.finish();
  }
}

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
  readonly #maximum: number;
  readonly #sources: RagSource[] = [];
  readonly #sentUuidsBySource: string[][] = [];
  readonly #texts: string[] = [];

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
    return this.#maximum - this.#text.length - this.#separator.length;
  }

  /** Adds one rendered source. One that is empty, or no longer fits once numbered, is left out. */
  add(rendered: Awaited<ReturnType<RagChunker['render']>>): boolean {
    if (rendered.text === '' || rendered.sources.length === 0) return false;

    const numbered = rendered.text.replace(FIRST_SOURCE_MARKER, `[${this.#sources.length + 1}]`);
    if (numbered.length > this.remaining) return false;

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

      this.#texts[index] += `${SOURCE_SEPARATOR}${neighbours.text}`;
      this.#sentUuidsBySource[index]?.push(...neighbours.uuids);
      for (const each of neighbours.uuids) shown.add(each);
    }
  }

  finish(): NoteContext {
    if (this.#text === '') return EMPTY_NOTE_CONTEXT;

    return {
      text: this.#text,
      sources: this.#sources,
      sentUuidsBySource: this.#sentUuidsBySource,
      sentUuids: [...new Set(this.#sentUuidsBySource.flat())],
    };
  }
}
