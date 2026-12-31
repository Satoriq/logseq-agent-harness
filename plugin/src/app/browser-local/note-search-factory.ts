import {
  GEMMA_NOTES_PROFILE,
  GEMMA_PICTURES_PROFILE,
  NativeRag,
  NoteSearch,
  pictureContent,
  QWEN_NOTES_PROFILE,
} from '../../engine/native-rag.ts';
import type { EmbeddingProfile, NativeRagBuildProgress, NativeRagOptions } from '../../engine/native-rag.ts';
import { NATIVE_RAG_EMBEDDING_MODEL } from '../../engine/gpu/native-models.ts';
import { PICTURE_EMBEDDING_MODEL } from '../../engine/gpu/search-models.ts';
import type { SearchModelId } from '../../engine/gpu/search-models.ts';
import type { NoteSearchMode } from '../../settings/plugin-settings-schema/note-search-settings.ts';
import { log } from '../../shared/logger.ts';
import type { GpuWorkerSlot } from './gpu-worker-slot.ts';
import type { IndexKind } from './note-index-progress.ts';
import { readGraphPicture } from './picture-files.ts';

/**
 * The worker keeps its physical WebGPU batches at two texts. Sending a small logical group to it keeps
 * a long build moving when Electron throttles this plugin frame in the background.
 */
const NOTES_PER_JOB = 32;
/** A picture takes about three seconds, so small jobs keep the progress and the saved state current. */
const PICTURES_PER_JOB = 4;

const NOTES_PROFILE: Readonly<Record<SearchModelId, EmbeddingProfile>> = {
  [NATIVE_RAG_EMBEDDING_MODEL.id]: QWEN_NOTES_PROFILE,
  [PICTURE_EMBEDDING_MODEL.id]: GEMMA_NOTES_PROFILE,
};

export type NoteSearchParts = {
  mode: NoteSearchMode;
  gpu: Pick<GpuWorkerSlot, 'get'>;
  /** What both indexes share: the graph, its privacy rules and storage. */
  shared: Omit<NativeRagOptions, 'embed' | 'vectors' | 'onProgress' | 'pieceSize'>;
  /** Characters in one extra piece of a long note; only the notes are cut. */
  notePieceSize: () => number;
  onProgress: (progress: NativeRagBuildProgress, kind: IndexKind) => void;
  createVectorStore: () => NonNullable<NativeRagOptions['vectors']>;
};

function createPictureIndex({ gpu, shared, onProgress, createVectorStore }: NoteSearchParts): NativeRag {
  const embedPictures = async (paths: readonly string[], onEmbedded?: (count: number) => void): Promise<number[][]> => {
    const vectors: number[][] = [];

    for (const path of paths) {
      // A path belongs to one graph; after a graph switch it would point into another one.
      await shared.ensureGraph();
      const picture = await readGraphPicture(path);
      vectors.push((picture && (await gpu.get().embedPicture(picture))) ?? []);
      onEmbedded?.(vectors.length);
    }

    return vectors;
  };

  return new NativeRag({
    ...shared,
    profile: GEMMA_PICTURES_PROFILE,
    content: pictureContent(shared.graph),
    embed: (texts) => gpu.get().embedRagBatched(texts, undefined, PICTURE_EMBEDDING_MODEL.id),
    embedDocuments: embedPictures,
    embedJobSize: PICTURES_PER_JOB,
    onProgress: (progress) => onProgress(progress, 'pictures'),
    vectors: createVectorStore(),
  });
}

export function createNoteSearch(parts: NoteSearchParts): NoteSearch {
  const { mode, gpu, shared, notePieceSize, onProgress, createVectorStore } = parts;
  const notes = new NativeRag({
    ...shared,
    profile: NOTES_PROFILE[mode.notesModel],
    pieceSize: notePieceSize,
    embed: (texts, onEmbedded) => gpu.get().embedRagBatched(texts, onEmbedded, mode.notesModel),
    embedJobSize: NOTES_PER_JOB,
    onProgress: (progress) => onProgress(progress, 'notes'),
    vectors: createVectorStore(),
  });
  return new NoteSearch({
    notes,
    pictures: mode.searchesPictures ? createPictureIndex(parts) : undefined,
    onPictureError: (error) => log.warn('the picture index could not be searched', error),
  });
}
