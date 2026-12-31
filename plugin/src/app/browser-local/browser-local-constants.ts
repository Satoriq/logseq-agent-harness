import { MS_PER_SECOND } from '../../../../core/src/shared/units.ts';
import { NATIVE_RAG_EMBEDDING_MODEL } from '../../engine/gpu/native-models.ts';
import { PICTURE_EMBEDDING_MODEL } from '../../engine/gpu/search-models.ts';
import type { SearchModelId } from '../../engine/gpu/search-models.ts';

export const MODEL_PROGRESS_INTERVAL_MS = MS_PER_SECOND;

export const CHAT_MODEL_STATUS = {
  notLoaded: 'Not loaded. Browser cache keeps model files after their first download.',
  ready: 'Ready for native chat in this Logseq session.',
  loading: (model: string) => `Loading ${model} for this chat…`,
  restarting: (model: string) => `Restarting ${model}…`,
  unnamedModel: 'browser-local model',
  prepareFailed: 'Browser-local model preparation failed.',
  restartFailed: 'Browser-local model restart failed.',
} as const;

export const NOTE_INDEX_STATUS = {
  notBuilt: 'Not built for this graph yet.',
  graphChanged: 'Not built for the newly active graph yet.',
  outdated: 'Search works, but this index was made in an older way or with another piece size. Build it again once.',
  upToDate: 'Index is up to date with your latest edits.',
  pending: (count: number) =>
    `${count} changed block${count === 1 ? '' : 's'} will be re-indexed after a quiet moment.`,
  modeChanged: 'Search mode changed. Each mode keeps its own index: build it once for this graph.',
  pieceSizeChanged: 'Piece size changed. Search still works; build the index again to use it.',
  preparing: (model: string, size: string) =>
    `Preparing ${model} (a first use downloads ${size}, checked against pinned SHA-256s)…`,
  starting: 'Embedding model ready. Starting this graph’s private RAG index…',
  removingModel: 'Removing cached embedding files…',
  buildFailed: 'Native RAG indexing failed.',
  reinstallFailed: 'Native RAG reinstall failed.',
} as const;

export const NOTE_INDEX_MESSAGE = {
  ready: 'Logseq AI native RAG index is ready.',
  failed: (reason: string) => `Logseq AI native RAG: ${reason}`,
} as const;

export const EMBEDDING_MODEL_NAME: Readonly<Record<SearchModelId, string>> = {
  [NATIVE_RAG_EMBEDDING_MODEL.id]: 'Qwen3-Embedding-0.6B',
  [PICTURE_EMBEDDING_MODEL.id]: 'EmbeddingGemma 2',
};

export const LOCAL_MODEL_TEXT = {
  downloadFailed: 'The download failed.',
  retryHint: 'Tick again to retry.',
  removeFailed: 'Could not delete the model files.',
  cancelled: 'Download cancelled.',
} as const;
