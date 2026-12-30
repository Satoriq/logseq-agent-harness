import { isUuid } from '../../../../core/src/shared/guards.ts';
import { BRIDGE_EVENT } from '../../../../core/src/contracts/bridge-events.ts';
import type { NoteSearchPurpose } from '../../../../core/src/contracts/bridge-events.ts';
import type { BridgeEvent } from '../../contracts/plugin-contracts';
import {
  MAX_ERROR_TEXT_CHARS,
  MAX_FAILURE_DETAIL_CHARS,
  MAX_PAGE_TITLE_CHARS,
} from '../../../../core/src/shared/text-limits.ts';

const MAX_QUERY_CHARS = 2_000;

/** A request older than this is history (a replayed event log), never work to do again. */
export const PANEL_REQUEST_FRESH_MS = 30_000;

export type NoteRef = { uuid: string; ordinal: number };

export type PanelRequestDeps = {
  bridge: {
    completeNoteSearch(
      id: string,
      result: { refs: readonly NoteRef[]; lexical?: true } | { error: string },
    ): Promise<unknown>;
    completeEditorAction(id: string, ok: boolean, message?: string): Promise<unknown>;
  } | null;
  /**
   * True when this Logseq window shows the graph the Bridge reads. Another window (a second
   * Logseq app on the same Bridge) may show it, so a window with another graph stays silent.
   */
  showsGraph?: (bridgeGraph: string) => Promise<boolean>;
  searchNotes?: (request: {
    lexical?: { offset: number; limit: number; include: string[] };
    policyDigest?: string;
    query: string;
    locality: 'local' | 'cloud';
    graph: string;
    purpose?: NoteSearchPurpose;
    project?: string | undefined;
    pastChats?: boolean;
    askingChat?: string | undefined;
    projectChats?: readonly string[];
    hybridWords?: number;
    hybridVectors?: number;
    bm25Cutoff?: number;
    gemmaCutoff?: number;
    rrf?: boolean;
    notes?: number;
    pictures?: number;
  }) => Promise<NoteRef[]>;
  renamePage?: (oldTitle: string, newTitle: string, pageUuid: string) => Promise<void>;
  /** The block that has the cursor: its id, or whether there is one. */
  editingBlock?: () => Promise<string | boolean>;
};

export function isFreshPanelRequest(event: BridgeEvent, now = Date.now()): boolean {
  return event.seq > 0 && Number.isFinite(event.ts) && now - event.ts <= PANEL_REQUEST_FRESH_MS;
}

function isUsablePageTitle(title: string): boolean {
  return title !== '' && title.length <= MAX_PAGE_TITLE_CHARS;
}

function renameFailure(error: unknown): string {
  const message = error instanceof Error ? error.message : 'Logseq did not rename the page.';
  return message.slice(0, MAX_FAILURE_DETAIL_CHARS);
}

type PanelBridge = NonNullable<PanelRequestDeps['bridge']>;
type NoteSearchRequest = {
  lexical?: { offset: number; limit: number; include: string[] };
  policyDigest?: string;
  id: string;
  query: string;
  locality: 'local' | 'cloud';
  graph?: string;
  purpose?: NoteSearchPurpose;
  project?: string;
  pastChats?: true;
  askingChat?: string;
  projectChats?: string[];
  hybridWords?: number;
  hybridVectors?: number;
  bm25Cutoff?: number;
  gemmaCutoff?: number;
  rrf?: boolean;
  notes?: number;
  pictures?: number;
};
type RenameRequest = { id: string; oldTitle: string; newTitle: string; pageUuid: string; graph?: string };

function isUsableSearch({ query, graph = '', project, askingChat }: NoteSearchRequest): boolean {
  if (![project, askingChat].every((id) => id === undefined || isUuid(id))) return false;

  return query.trim() !== '' && query.length <= MAX_QUERY_CHARS && graph !== '';
}

function isUsableRename({ oldTitle, newTitle, pageUuid }: RenameRequest): boolean {
  return isUuid(pageUuid) && isUsablePageTitle(oldTitle) && isUsablePageTitle(newTitle);
}

async function isForOpenGraph(graph: string, { showsGraph }: PanelRequestDeps): Promise<boolean> {
  return graph === '' || !showsGraph || (await showsGraph(graph).catch(() => false));
}

async function answerNoteSearch(
  { id, graph = '', ...search }: NoteSearchRequest,
  bridge: PanelBridge,
  dependencies: PanelRequestDeps,
): Promise<void> {
  // A panel without an index (the Logseq AI app) stays silent: the plugin in Logseq answers.
  const { searchNotes } = dependencies;
  if (!searchNotes || !(await isForOpenGraph(graph, dependencies))) return;

  try {
    const refs = await searchNotes({ ...search, graph });
    await bridge.completeNoteSearch(id, { refs, ...(search.lexical ? { lexical: true as const } : {}) });
  } catch (error) {
    const message = error instanceof Error ? error.message.slice(0, MAX_ERROR_TEXT_CHARS) : 'The note search failed.';
    await bridge.completeNoteSearch(id, { error: message }).catch(() => undefined);
  }
}

async function answerRename(
  { id, oldTitle, newTitle, pageUuid, graph = '' }: RenameRequest,
  bridge: PanelBridge,
  dependencies: PanelRequestDeps,
): Promise<void> {
  if (!(await isForOpenGraph(graph, dependencies))) return;

  try {
    if (!dependencies.renamePage) throw new Error("This panel can't rename pages.");

    await dependencies.renamePage(oldTitle, newTitle, pageUuid.toLowerCase());
    await bridge.completeEditorAction(id, true);
  } catch (error) {
    await bridge.completeEditorAction(id, false, renameFailure(error)).catch(() => undefined);
  }
}

/** Lets the Bridge wait while you type in a note that it is about to change. Only the block's id is sent. */
async function answerEditing(
  { id, graph = '' }: { id: string; graph?: string },
  bridge: PanelBridge,
  dependencies: PanelRequestDeps,
): Promise<void> {
  const { editingBlock } = dependencies;
  if (!editingBlock || !(await isForOpenGraph(graph, dependencies))) return;

  const editing = await editingBlock().catch(() => false);
  await bridge.completeEditorAction(id, true, typeof editing === 'string' ? editing : undefined).catch(() => undefined);
}

const REQUEST_EVENTS: ReadonlySet<string> = new Set([
  BRIDGE_EVENT.notesSearch,
  BRIDGE_EVENT.editorRenamePage,
  BRIDGE_EVENT.editorEditing,
]);

type PanelRequest = Extract<
  BridgeEvent,
  {
    type: typeof BRIDGE_EVENT.notesSearch | typeof BRIDGE_EVENT.editorRenamePage | typeof BRIDGE_EVENT.editorEditing;
  }
>;

export function isPanelRequest(event: BridgeEvent): event is PanelRequest {
  return REQUEST_EVENTS.has(event.type);
}

/**
 * Answers the Bridge's requests for this panel's note index (`notes.search`) and Logseq's
 * editor (`editor.rename_page`, `editor.editing`), from a chat tab or the Connected apps channel. The answer is
 * block ids or a done/failed flag, never note text: the Bridge re-reads and filters for the model.
 * Returns true when the event was such a request, answered or deliberately ignored.
 */
export function answerPanelRequest(event: BridgeEvent, dependencies: PanelRequestDeps): boolean {
  if (!isPanelRequest(event)) return false;

  const { bridge } = dependencies;
  if (!isFreshPanelRequest(event) || !bridge || !isUuid(event.data.id)) return true;

  if (event.type === BRIDGE_EVENT.notesSearch) {
    if (isUsableSearch(event.data)) void answerNoteSearch(event.data, bridge, dependencies);
  } else if (event.type === BRIDGE_EVENT.editorEditing) {
    void answerEditing(event.data, bridge, dependencies);
  } else if (isUsableRename(event.data)) {
    void answerRename(event.data, bridge, dependencies);
  }

  return true;
}
