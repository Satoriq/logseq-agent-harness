import { parseVectors } from './embedding-vectors.ts';
import type { NativeModelProgress } from './native-chat-types.ts';
import type { PictureInput } from './picture-input.ts';
import { PICTURE_EMBEDDING_MODEL, PICTURE_TOKENS } from './search-models.ts';
import { loadTransformersExports, verifyCachedFiles } from './transformers-runtime.ts';

declare const decoded: unique symbol;
export type DecodedPicture = { readonly [decoded]: true };

/** EmbeddingGemma 2: puts text and pictures in one vector space. */
export type PictureEmbedder = {
  embed(texts: readonly string[]): Promise<number[][]>;
  /** Decodes a picture file; rejects when it is damaged or not a picture. */
  readPicture(picture: PictureInput): Promise<DecodedPicture>;
  embedPicture(picture: DecodedPicture): Promise<number[]>;
  dispose(): void;
};

type ProgressOption = { progress_callback?: (progress: NativeModelProgress) => void };
type EmbeddingTensor = { tolist(): unknown; dispose?: () => void };
type EmbeddingInputs = Record<string, unknown>;
type EmbeddingModel = {
  (inputs: EmbeddingInputs): Promise<{ sentence_embedding: EmbeddingTensor }>;
  dispose?: () => void;
};
type EmbeddingProcessor = {
  (text: readonly string[], images?: readonly unknown[][]): Promise<EmbeddingInputs>;
  image_processor: { max_soft_tokens: number };
};
type ModelConfig = { audio_config?: unknown };

/** transformers.js's own export names stay data rather than our identifiers. */
const TRANSFORMERS_EXPORT = { config: 'AutoConfig', model: 'AutoModel' } as const;

type EmbeddingGemmaRuntime = {
  [TRANSFORMERS_EXPORT.config]: { from_pretrained(model: string, options: { revision: string }): Promise<ModelConfig> };
  AutoProcessor: {
    from_pretrained(model: string, options: { revision: string } & ProgressOption): Promise<EmbeddingProcessor>;
  };
  [TRANSFORMERS_EXPORT.model]: {
    from_pretrained(
      model: string,
      options: { revision: string; config: ModelConfig; device: 'webgpu'; dtype: string } & ProgressOption,
    ): Promise<EmbeddingModel>;
  };
  RawImage: { fromBlob(blob: Blob): Promise<DecodedPicture> };
};

const IMAGE_PLACEHOLDER = '<|image|>';
/** The model's own markers: note text must not be able to add one. */
const MODEL_MARKER = /<\|?[\w-]{1,40}\|?>/gu;

async function vectorsOf(model: EmbeddingModel, inputs: EmbeddingInputs, count: number): Promise<number[][]> {
  const { sentence_embedding: embedding } = await model(inputs);

  try {
    return parseVectors(embedding.tolist(), count);
  } finally {
    embedding.dispose?.();
  }
}

export async function createPictureEmbedder(
  wasmPaths: { wasm: string; mjs: string },
  onProgress?: (progress: NativeModelProgress) => void,
): Promise<PictureEmbedder> {
  const { id, revision, dtype } = PICTURE_EMBEDDING_MODEL;
  const runtime = await loadTransformersExports<EmbeddingGemmaRuntime>(wasmPaths);
  await verifyCachedFiles(id, onProgress);
  const progressOption: ProgressOption = onProgress === undefined ? {} : { progress_callback: onProgress };
  const config = await runtime[TRANSFORMERS_EXPORT.config].from_pretrained(id, { revision });
  // Without its settings the audio encoder is neither requested nor loaded.
  config.audio_config = null;
  const [processor, model] = await Promise.all([
    runtime.AutoProcessor.from_pretrained(id, { revision, ...progressOption }),
    runtime[TRANSFORMERS_EXPORT.model].from_pretrained(id, {
      revision,
      config,
      device: 'webgpu',
      dtype,
      ...progressOption,
    }),
  ]);
  processor.image_processor.max_soft_tokens = PICTURE_TOKENS;
  return {
    async embed(texts) {
      if (texts.length === 0) return [];

      return vectorsOf(model, await processor(texts.map((text) => text.replace(MODEL_MARKER, ' '))), texts.length);
    },
    readPicture: ({ mediaType, data }) => runtime.RawImage.fromBlob(new Blob([data], { type: mediaType })),
    async embedPicture(image) {
      const [vector] = await vectorsOf(model, await processor([IMAGE_PLACEHOLDER], [[image]]), 1);
      return vector ?? [];
    },
    dispose() {
      model.dispose?.();
    },
  };
}
