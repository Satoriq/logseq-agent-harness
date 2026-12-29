import { NATIVE_RAG_EMBEDDING_MODEL } from './native-models.ts';

/** The models that turn notes and pictures into vectors for note search. */

/** The model note search uses, for notes and pictures alike: one vector space. Loaded without its audio encoder. */
export const PICTURE_EMBEDDING_MODEL = {
  id: 'onnx-community/embeddinggemma-2-ONNX',
  revision: 'daa72c5',
  dtype: 'q4',
} as const;

/**
 * How finely a picture is read; its index must be rebuilt when this changes. Measured 2026-12-22 on an M2: 280
 * (the model's default) took 2.8-3.5 s a picture, 140 about 1.3 s and 70 about 0.5 s. The user chose detail over
 * indexing speed: a 1920x1080 screenshot is read at 1056x576, against 720x384 with 140.
 */
export const PICTURE_TOKENS = 280;

export const SEARCH_MODEL_IDS = [NATIVE_RAG_EMBEDDING_MODEL.id, PICTURE_EMBEDDING_MODEL.id] as const;

export type SearchModelId = (typeof SEARCH_MODEL_IDS)[number];

export function isSearchModelId(value: unknown): value is SearchModelId {
  return SEARCH_MODEL_IDS.some((id) => id === value);
}
