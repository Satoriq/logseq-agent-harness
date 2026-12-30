import { CHAT_PAGE, PAGES_WITHHELD_FROM_CHATS } from '../../../../core/src/contracts/chat-memory.ts';
import {
  chatAnswerContent,
  GEMMA_CHAT_ANSWERS_PROFILE,
  GEMMA_NOTES_PROFILE,
  GEMMA_PICTURES_PROFILE,
  NativeRag,
  noteContent,
  NoteSearch,
  pictureContent,
} from '../../engine/native-rag.ts';
import type { MinScores, NativeRagBuildProgress, NativeRagOptions, PastChatParts } from '../../engine/native-rag.ts';
import { PICTURE_EMBEDDING_MODEL } from '../../engine/gpu/search-models.ts';
import { log } from '../../shared/logger.ts';
import type { PieceSize } from '../../engine/native-rag/note-pieces.ts';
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

export type NoteSearchParts = {
  gpu: Pick<GpuWorkerSlot, 'get'>;
  /** What both indexes share: the graph, its privacy rules and storage. */
  shared: Omit<NativeRagOptions, 'embed' | 'vectors' | 'onProgress' | 'minScores'>;
  pieceSize: PieceSize;
  /** For notes and chats: pictures score on a scale of their own. */
  noteMinScores: () => MinScores;
  /** Read at each search, so a changed setting counts at once. */
  maxPictures: () => number;
  /** Read at each indexing of the saved chats. */
  pastChats: () => PastChatParts;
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

/** What the index of notes and the one of past answers have in common. */
function textIndexOptions(parts: NoteSearchParts, kind: IndexKind): NativeRagOptions {
  const { gpu, shared, noteMinScores, onProgress, createVectorStore } = parts;
  return {
    ...shared,
    withheldPages: PAGES_WITHHELD_FROM_CHATS,
    minScores: noteMinScores,
    embed: (texts, onEmbedded) => gpu.get().embedRagBatched(texts, onEmbedded, PICTURE_EMBEDDING_MODEL.id),
    embedJobSize: NOTES_PER_JOB,
    onProgress: (progress) => onProgress(progress, kind),
    vectors: createVectorStore(),
  };
}

export function createNoteSearch(parts: NoteSearchParts): NoteSearch {
  const { shared, pastChats } = parts;
  const { graph } = shared;
  return new NoteSearch({
    notes: new NativeRag({
      ...textIndexOptions(parts, 'notes'),
      profile: GEMMA_NOTES_PROFILE,
      content: noteContent(graph, pastChats, parts.pieceSize),
    }),
    chatAnswers: new NativeRag({
      ...textIndexOptions(parts, 'chatAnswers'),
      profile: GEMMA_CHAT_ANSWERS_PROFILE,
      content: chatAnswerContent(graph, pastChats),
    }),
    chatPage: async () => (await graph.pageByTitle(CHAT_PAGE))?.uuid ?? null,
    onChatError: (error) => log.warn('the past chats could not be searched', error),
    pictures: createPictureIndex(parts),
    maxPictures: parts.maxPictures,
    onPictureError: (error) => log.warn('the picture index could not be searched', error),
  });
}
