import { recordWarning } from '../../shared/warning-log/index.ts';
import { displayText } from '../../../../core/src/shared/text-format.ts';
import { errorMessage } from '../../../../core/src/shared/errors.ts';
import { readRecord } from '../../../../core/src/shared/field-readers.ts';
import { PICTURE_EMBEDDING_MODEL } from '../../engine/gpu/search-models.ts';
import type { SearchModelId } from '../../engine/gpu/search-models.ts';
import { NativeRagRefreshScheduler, startRagStoreConnection } from '../../engine/native-rag.ts';
import type { NoteSearch, RagStoreConnection } from '../../engine/native-rag.ts';
import {
  createPluginPrivacySnapshotStoreForGraph,
  policyFromPluginPrivacySnapshot,
} from '../../engine/privacy-store/index.ts';
import type { PluginPrivacySnapshot } from '../../engine/privacy-store/index.ts';
import { SdkGraphPort } from '../../engine/sdk-graph/index.ts';
import type { NoteSearchMode } from '../../settings/plugin-settings-schema/note-search-settings.ts';
import { log } from '../../shared/logger.ts';
import { activeGraphName, editingState, loadPrivacySnapshot } from '../logseq-host.ts';
import { currentNotePieceSize } from '../note-piece-choice.ts';
import { EMBEDDING_MODEL_NAME, NOTE_INDEX_MESSAGE, NOTE_INDEX_STATUS } from './browser-local-constants.ts';
import type { GpuWorkerSlot } from './gpu-worker-slot.ts';
import { downloadSize } from './model-progress-text.ts';
import type { ModelStatusBoard } from './model-status.ts';
import { NoteIndexProgress } from './note-index-progress.ts';
import { createNoteSearch } from './note-search-factory.ts';

const GPU_FAILURE =
  /\b(?:webgpu|gpubuffer|buffer mapping|mapasync|failed to allocate memory|failed to call ortrun)\b/iu;

/** Typing asks again and again; a model unloaded since then is loaded again after this long. */
const WARM_UP_PAUSE_MS = 30_000;

/** One graph's index, with the graph reads and the privacy rules it was made with. */
export type GraphNoteIndex = {
  graph: string;
  rag: NoteSearch;
  changes: NativeRagRefreshScheduler;
  nativeGraph: SdkGraphPort;
  policy: ReturnType<typeof policyFromPluginPrivacySnapshot>;
};

type OpenGraph = Pick<GraphNoteIndex, 'graph' | 'nativeGraph' | 'policy'> & { snapshot: PluginPrivacySnapshot };

function isGpuFailure(error: unknown): boolean {
  // A GPU or DOM error from Logseq's own window is not an `instanceof` this window's Error.
  const { name, message } = readRecord(error);
  return GPU_FAILURE.test(typeof error === 'string' ? error : `${displayText(name)} ${displayText(message)}`);
}

// The store returns normalized snapshots. Two different saves can share a millisecond.
function sameSnapshot(left: PluginPrivacySnapshot, right: PluginPrivacySnapshot | null): boolean {
  return JSON.stringify(left) === JSON.stringify(right);
}

/** Every model this mode loads, each once. */
function modelsOf(mode: NoteSearchMode): SearchModelId[] {
  return [...new Set([mode.notesModel, ...(mode.searchesPictures ? [PICTURE_EMBEDDING_MODEL.id] : [])])];
}

/** The note-search index of the graph Logseq shows, in the search mode the settings pick. */
export class NoteIndex {
  readonly #gpu: GpuWorkerSlot;
  readonly #status: ModelStatusBoard;
  readonly #mode: () => NoteSearchMode;
  readonly #progress: NoteIndexProgress;
  #active: (GraphNoteIndex & { snapshot: PluginPrivacySnapshot }) | null = null;
  // Vectors are parsed, kept and scored in their own worker, never in this frame.
  #store: RagStoreConnection | null = null;
  #storeNames = 0;
  #warmedAt = Number.NEGATIVE_INFINITY;

  constructor(gpu: GpuWorkerSlot, status: ModelStatusBoard, mode: () => NoteSearchMode) {
    this.#gpu = gpu;
    this.#mode = mode;
    this.#status = status;
    this.#progress = new NoteIndexProgress(status);
  }

  async forActiveGraph(): Promise<GraphNoteIndex> {
    const graph = await activeGraphName();
    if (!graph) throw new Error('Native Qwen runtime needs Logseq to have one active DB graph.');

    const snapshot = await loadPrivacySnapshot(graph);
    if (this.#active?.graph === graph && sameSnapshot(this.#active.snapshot, snapshot)) return this.#active;

    this.drop();
    const nativeGraph = new SdkGraphPort({ db: logseq.DB, graph });
    const policy = policyFromPluginPrivacySnapshot(snapshot);
    const openGraph = { graph, nativeGraph, policy, snapshot };
    await this.#ensureGraph(openGraph);
    const rag = this.#createRag(openGraph);
    this.#active = {
      graph,
      nativeGraph,
      policy,
      rag,
      snapshot,
      changes: this.#followChanges(rag),
    };
    void this.#showIfOutdated(rag).catch(() => undefined);
    return this.#active;
  }

  /**
   * Do not wake the model merely because a graph changes: only record what
   * an explicitly built index is missing.
   */
  noteChanged(uuids: readonly string[]): void {
    if (uuids.length > 0) void this.#active?.changes.noteChanged(uuids);
  }

  /** Stops the current index's refreshes and frees its vectors (graph or privacy changed). */
  drop(): void {
    const active = this.#active;
    this.#active = null;
    active?.changes.stop();
    void active?.rag.dispose().catch(() => undefined);
  }

  /**
   * Loads the models and the saved index while a question is being typed; the first load takes
   * seconds. Without an index there is nothing to search, so nothing is loaded.
   */
  async warmUp(): Promise<void> {
    if (this.#status.current.rag.state === 'working' || Date.now() - this.#warmedAt < WARM_UP_PAUSE_MS) return;

    this.#warmedAt = Date.now();

    try {
      const { rag } = await this.forActiveGraph();
      if (!(await rag.open())) return;

      for (const id of modelsOf(this.#mode())) await this.#gpu.get().prepareNativeRagModel(undefined, id);
    } catch (error) {
      log.warn('could not load note search ahead of the question', error);
    }
  }

  settingsChanged(isChanged: (key: 'noteSearchMode' | 'notePieceSize') => boolean): void {
    if (isChanged('noteSearchMode')) this.#modeChanged();
    else if (isChanged('notePieceSize')) this.#pieceSizeChanged();
  }

  /** Another search mode has other models and its own index. */
  #modeChanged(): void {
    this.drop();
    this.#status.set('rag', { state: 'idle', phase: 'download', detail: NOTE_INDEX_STATUS.modeChanged });
    void this.#gpu
      .releaseSearchModels()
      .catch((error: unknown) => log.warn('could not release the search models', error));
  }

  /** Search goes on with the index as it is; the next build adds, replaces or removes only the pieces. */
  #pieceSizeChanged(): void {
    if (this.#status.current.rag.state === 'working') return;

    this.#status.set('rag', { state: 'idle', phase: 'index', detail: NOTE_INDEX_STATUS.pieceSizeChanged });
  }

  async #prepareModels(): Promise<void> {
    for (const id of modelsOf(this.#mode())) {
      const name = EMBEDDING_MODEL_NAME[id];
      this.#status.set('rag', {
        state: 'working',
        phase: 'download',
        detail: NOTE_INDEX_STATUS.preparing(name, downloadSize(id)),
      });
      await this.#gpu.get().prepareNativeRagModel(this.#status.progress('rag', name), id);
    }
  }

  async build(): Promise<void> {
    this.#progress.reset();

    try {
      await this.#prepareModels();
      this.#status.set('rag', { state: 'working', phase: 'index', detail: NOTE_INDEX_STATUS.starting });
      const index = await this.forActiveGraph();
      await index.rag.rebuild();
      index.changes.clear();
      this.#status.set('rag', { state: 'ready', phase: 'ready', detail: this.#progress.summary() });
      // The piece size can change while a build runs.
      await this.#showIfOutdated(index.rag);
      await logseq.UI.showMsg(NOTE_INDEX_MESSAGE.ready, 'success');
    } catch (error) {
      if (isGpuFailure(error)) this.#gpu.reset('native RAG WebGPU allocation failed');

      await this.#reportFailure('index', errorMessage(error, NOTE_INDEX_STATUS.buildFailed));
    }
  }

  async reinstallModel(): Promise<void> {
    this.#status.set('rag', { state: 'working', phase: 'download', detail: NOTE_INDEX_STATUS.removingModel });

    try {
      // A reinstall is also an explicit recovery action after a device error.
      this.#gpu.reset('manual native RAG reinstall');
      for (const id of modelsOf(this.#mode())) await this.#gpu.get().reinstallNativeRagModel(id);

      await this.build();
    } catch (error) {
      if (isGpuFailure(error)) this.#gpu.reset('native RAG reinstall WebGPU allocation failed');

      await this.#reportFailure('download', errorMessage(error, NOTE_INDEX_STATUS.reinstallFailed));
    }
  }

  dispose(): void {
    this.#active?.changes.stop();
    this.#store?.terminate();
  }

  async #showIfOutdated(rag: NoteSearch): Promise<void> {
    if (!(await rag.isOutdated()) || this.#status.current.rag.state === 'working') return;

    this.#status.set('rag', { state: 'idle', phase: 'index', detail: NOTE_INDEX_STATUS.outdated });
  }

  async #reportFailure(phase: 'index' | 'download', detail: string): Promise<void> {
    this.#status.set('rag', { state: 'error', phase, detail });
    recordWarning(detail, { source: 'index' });
    await logseq.UI.showMsg(NOTE_INDEX_MESSAGE.failed(detail), 'error');
  }

  async #ensureGraph({ graph, nativeGraph, snapshot }: OpenGraph): Promise<void> {
    const readiness = await nativeGraph.readiness();
    if (!readiness.supported) throw new Error('Native RAG requires the Logseq DB graph schema.');

    const store = await createPluginPrivacySnapshotStoreForGraph(logseq.FileStorage, graph);

    if (!sameSnapshot(snapshot, await store.readForGraph(graph))) {
      throw new Error('Note search privacy settings changed. Please retry.');
    }

    if ((await activeGraphName()) !== graph) {
      throw new Error('The active graph changed while native RAG was running.');
    }
  }

  #createRag(openGraph: OpenGraph): NoteSearch {
    const { graph, nativeGraph, policy, snapshot } = openGraph;
    const store = (this.#store ??= startRagStoreConnection());
    const shared = {
      sourceDiversity: () => logseq.settings?.sourceDiversity !== false,
      quickSearch: () => logseq.settings?.quickNoteSearch === true,
      graphName: graph,
      graph: nativeGraph,
      policy,
      storage: logseq.FileStorage,
      ensureGraph: () => this.#ensureGraph(openGraph),
      policyUpdatedAt: snapshot.updatedAt,
      bannedWords: () => Promise.resolve(snapshot.bannedWords),
    };
    return createNoteSearch({
      mode: this.#mode(),
      gpu: this.#gpu,
      shared,
      notePieceSize: currentNotePieceSize,
      onProgress: (progress, kind) => this.#progress.report(progress, kind),
      // A fresh name per index: a replaced index can never touch its successor's vectors.
      createVectorStore: () => store.store(`rag-${(this.#storeNames += 1)}`),
    });
  }

  /**
   * A graph edit never rebuilds the whole index: once the user has been idle
   * (and is not typing in a block), only the changed pages are re-chunked,
   * and only fragments whose text changed are embedded again.
   */
  #followChanges(rag: NoteSearch): NativeRagRefreshScheduler {
    return new NativeRagRefreshScheduler({
      hasIndex: () => rag.hasIndex(),
      refresh: (uuids) => rag.refresh(uuids),
      isEditing: async () => (await editingState()) !== false,
      onPending: (count) => {
        if (this.#status.current.rag.state === 'working') return;

        this.#status.set('rag', {
          state: 'ready',
          phase: 'ready',
          detail: count === 0 ? NOTE_INDEX_STATUS.upToDate : NOTE_INDEX_STATUS.pending(count),
        });
        if (count === 0) void this.#showIfOutdated(rag).catch(() => undefined);
      },
      onError: (error) => log.warn('native RAG change tracking failed', error),
    });
  }
}
