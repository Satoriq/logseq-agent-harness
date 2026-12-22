import { probeWebGpu } from './gpu-probe.ts';
import { isGpuWorkerRequest, MAX_WORKER_ERROR_CHARS } from './gpu-worker-protocol.ts';
import type { GpuWorkerReply, GpuWorkerRequest, GpuWorkerResult } from './gpu-worker-protocol.ts';
import { errorMessage } from '../../../../core/src/shared/errors.ts';
import {
  createNativeChatTokenCounter,
  createNativeHuggingFaceEmbedder,
  createNativeHuggingFaceGenerator,
  nativeChatModel,
  NATIVE_TRANSFORMERS_CACHE_KEY,
} from './native-huggingface-runtime.ts';
import type {
  NativeChatGeneration,
  NativeChatTokenCounter,
  NativeHuggingFaceEmbedder,
  NativeHuggingFaceGenerator,
  NativeModelProgress,
} from './native-huggingface-runtime.ts';
import { MAX_GPU_WORKER_TEXT_CHARS } from './gpu-worker-protocol.ts';
import { embedInBatches } from './embedding-batches.ts';
import { createPictureEmbedder } from './embedding-gemma-runtime.ts';
import type { PictureEmbedder } from './embedding-gemma-runtime.ts';
import type { PictureInput } from './picture-input.ts';
import { ResidentModels } from './resident-models.ts';
import { PICTURE_EMBEDDING_MODEL } from './search-models.ts';
import type { SearchModelId } from './search-models.ts';
import { createCohereSpeechTranscriber } from './native-cohere-speech-runtime.ts';
import { createNativeSpeechTranscriber } from './native-speech-runtime.ts';
import type { NativeSpeechTranscriber } from './native-speech-runtime.ts';
import { nativeSpeechModel } from '../speech/speech-models.ts';
import { createLogger } from '../../shared/logger.ts';
import { MAX_ERROR_TEXT_CHARS } from '../../../../core/src/shared/text-limits.ts';

const workerLog = createLogger('native-worker');

type WorkerScope = {
  addEventListener(type: 'message', listener: (event: { data: unknown }) => void): void;
  postMessage(message: GpuWorkerReply): void;
};

const worker = globalThis as unknown as WorkerScope;
// Transformers.js imports ONNX Runtime's WebGPU entry point. In the installed
// ONNX Runtime build that entry point requires the matching Asyncify artifacts;
// the plain WASM pair has no `webgpuInit`, which made native Qwen fail before a
// model asset could be loaded.
const wasmPath = new URL('onnxruntime-web/ort-wasm-simd-threaded.asyncify.wasm', import.meta.url).toString();
const wasmFactoryPath = new URL('onnxruntime-web/ort-wasm-simd-threaded.asyncify.mjs', import.meta.url).toString();
const wasmPaths = { wasm: wasmPath, mjs: wasmFactoryPath };
/** Four at a time was no faster on an M2, and takes more memory. */
const NATIVE_RAG_GPU_BATCH_SIZE = 2;
/** Tokenizer-only counters: counting a prompt never swaps WebGPU sessions. */
const tokenCounters = new Map<string, Promise<NativeChatTokenCounter>>();
/** The generation an interrupt can stop right now. */
let activeGeneration: { id: string; interrupt: () => void } | null = null;
/** Interrupts that arrived before their generation left the queue (bounded). */
const interruptedBeforeStart = new Set<string>();
const MAX_REMEMBERED_INTERRUPTS = 64;

let queue = Promise.resolve();

function tokenCounterFor(modelId: string): Promise<NativeChatTokenCounter> {
  const model = nativeChatModel(modelId);
  if (!model) return Promise.reject(new Error('unknown approved native chat model'));

  let counter = tokenCounters.get(model.id);

  if (!counter) {
    counter = createNativeChatTokenCounter(model, wasmPaths);
    tokenCounters.set(model.id, counter);
    // A failed load (for example offline before the first download) may be retried.
    counter.catch(() => tokenCounters.delete(model.id));
  }

  return counter;
}

function abortedBeforeStart(id: string): boolean {
  return interruptedBeforeStart.delete(id);
}

const isCount = (value: unknown): boolean => Number.isSafeInteger(value) && (value as number) >= 0;

/** Which reported numbers reach the panel, and when each is sound. */
const PROGRESS_NUMBERS = {
  loaded: (value) => Number.isFinite(value),
  total: (value) => Number.isFinite(value),
  progress: (value) => Number.isFinite(value),
  tokens: isCount,
  elapsedMs: (value) => Number.isFinite(value) && (value as number) >= 0,
} satisfies Partial<Record<keyof NativeModelProgress, (value: unknown) => boolean>>;

const PROGRESS_TEXTS = ['file', 'detail'] as const;

/** Keeps only the known, well-formed fields of a progress report. */
function cleanProgress(progress: NativeModelProgress): NativeModelProgress {
  const clean: NativeModelProgress = { status: progress.status };

  for (const key of Object.keys(PROGRESS_NUMBERS) as (keyof typeof PROGRESS_NUMBERS)[]) {
    const value = progress[key];
    if (value !== undefined && PROGRESS_NUMBERS[key](value)) clean[key] = value;
  }

  for (const key of PROGRESS_TEXTS) {
    const value = progress[key];
    if (typeof value === 'string') clean[key] = value.slice(0, MAX_ERROR_TEXT_CHARS);
  }

  return clean;
}

function progressFor(requestId: string): (progress: NativeModelProgress) => void {
  return (progress) => {
    if (!progress || typeof progress.status !== 'string' || progress.status === '') return;

    worker.postMessage({ id: requestId, type: 'progress', progress: cleanProgress(progress) });
  };
}

/** Delete just one fixed model's remote assets, never the user's other browser caches. */
async function clearCachedNativeModel(modelId: string): Promise<void> {
  if (!('caches' in globalThis)) return;

  const cache = await globalThis.caches.open(NATIVE_TRANSFORMERS_CACHE_KEY);
  const prefix = `/${modelId}/resolve/`;
  const entries = await cache.keys();
  await Promise.all(
    entries.map(async (entry) => {
      let url: URL;

      try {
        url = new URL(entry.url);
      } catch {
        return;
      }

      if (url.protocol === 'https:' && url.hostname === 'huggingface.co' && url.pathname.startsWith(prefix)) {
        await cache.delete(entry);
      }
    }),
  );
}

const residentModels = new ResidentModels((error) =>
  workerLog.warn('a model did not fit next to the others; retrying with the GPU to itself', {
    error: errorMessage(error, 'unknown').slice(0, MAX_WORKER_ERROR_CHARS),
  }),
);

type SearchEmbedder = NativeHuggingFaceEmbedder | PictureEmbedder;
type OnProgress = (progress: NativeModelProgress) => void;

function activatePictureModel(onProgress?: OnProgress): Promise<PictureEmbedder> {
  return residentModels.activate({
    role: 'search',
    id: PICTURE_EMBEDDING_MODEL.id,
    create: (report) => createPictureEmbedder(wasmPaths, report),
    onProgress,
  });
}

function activateSearchModel(id: SearchModelId, onProgress?: OnProgress): Promise<SearchEmbedder> {
  if (id === PICTURE_EMBEDDING_MODEL.id) return activatePictureModel(onProgress);

  return residentModels.activate({
    role: 'search',
    id,
    create: (report) => createNativeHuggingFaceEmbedder(wasmPaths, report),
    onProgress,
  });
}

async function activateNativeChat(modelId: string, onProgress?: OnProgress): Promise<NativeHuggingFaceGenerator> {
  const model = nativeChatModel(modelId);
  if (!model) throw new Error('unknown approved native chat model');

  return residentModels.activate({
    role: 'chat',
    id: model.id,
    create: (report) => createNativeHuggingFaceGenerator(model, wasmPaths, report),
    onProgress,
  });
}

async function activateNativeSpeech(modelId: string, onProgress?: OnProgress): Promise<NativeSpeechTranscriber> {
  const model = nativeSpeechModel(modelId);
  if (!model) throw new Error('unknown voice model');

  const create = model.family === 'cohere' ? createCohereSpeechTranscriber : createNativeSpeechTranscriber;
  return residentModels.activate({
    role: 'speech',
    id: modelId,
    create: (report) => create(wasmPaths, report),
    onProgress,
  });
}

/** Frees the voice model; its files stay in the cache. True when the worker now holds no model at all. */
async function releaseNativeSpeech(): Promise<boolean> {
  const released = await residentModels.release('speech');
  return released && residentModels.isEmpty;
}

/** A damaged or unsupported file must not stop the rest of the index. */
async function embedPicture(picture: PictureInput, onProgress?: OnProgress): Promise<number[] | null> {
  const model = await activatePictureModel(onProgress);
  const image = await model.readPicture(picture).catch(() => null);
  return image === null ? null : model.embedPicture(image);
}

/** The worker owns the individual WebGPU batches; callers see one bounded job. */
async function embedNativeRagBatched(
  modelId: SearchModelId,
  texts: readonly string[],
  onProgress?: OnProgress,
): Promise<number[][]> {
  const embedding = await activateSearchModel(modelId, onProgress);
  return embedInBatches(texts, {
    batchSize: NATIVE_RAG_GPU_BATCH_SIZE,
    embed: (batch) => embedding.embed(batch),
    onEmbedded: (count) => onProgress?.({ status: 'rag:embedding', progress: count / texts.length }),
  });
}

function postReplyText(id: string, text: string): void {
  for (let start = 0; start < text.length; start += MAX_GPU_WORKER_TEXT_CHARS) {
    worker.postMessage({ id, type: 'text', text: text.slice(start, start + MAX_GPU_WORKER_TEXT_CHARS) });
  }
}

function assertNotInterrupted(id: string): void {
  if (abortedBeforeStart(id)) throw new Error('The request was aborted.');
}

async function generateChat(request: RequestOf<'generate-chat'>): Promise<NativeChatGeneration> {
  const progress = progressFor(request.id);
  workerLog.info('generate-chat', {
    messages: request.messages.length,
    messageChars: request.messages.reduce((total, message) => total + message.content.length, 0),
    tools: request.tools?.length ?? 0,
  });
  assertNotInterrupted(request.id);
  progress({ status: 'generation:worker-activate-chat' });
  const chat = await activateNativeChat(request.model, progress);
  assertNotInterrupted(request.id);
  progress({ status: 'generation:worker-chat-active' });

  try {
    const result = await chat.generate(request.messages, request.tools, {
      onProgress: progress,
      ...(request.images === undefined ? {} : { images: request.images }),
      onText: (text) => postReplyText(request.id, text),
      onInterruptible: (interrupt) => {
        activeGeneration = { id: request.id, interrupt };
      },
    });
    progress({ status: 'generation:worker-result' });
    return result;
  } finally {
    if (activeGeneration?.id === request.id) activeGeneration = null;
  }
}

type RequestOf<Type extends GpuWorkerRequest['type']> = Extract<GpuWorkerRequest, { type: Type }>;
type QueuedType = Exclude<GpuWorkerRequest['type'], 'interrupt-chat'>;
type QueuedRequest = RequestOf<QueuedType>;

/** One answer per queued request type; the returned value is posted as its result. */
const ANSWERS: { [Type in QueuedType]: (request: RequestOf<Type>) => Promise<GpuWorkerResult> } = {
  probe: () => probeWebGpu(),
  'prepare-rag-model': async ({ id, model }) => {
    await activateSearchModel(model, progressFor(id));
    return null;
  },
  'prepare-chat-model': async ({ id, model }) => {
    await activateNativeChat(model, progressFor(id));
    return null;
  },
  'reinstall-rag-model': async ({ model }) => {
    await residentModels.release('search', model);
    await clearCachedNativeModel(model);
    return null;
  },
  'reinstall-chat-model': async ({ model }) => {
    await residentModels.release('chat');
    tokenCounters.delete(model);
    await clearCachedNativeModel(model);
    return null;
  },
  'release-chat-model': async () => {
    await residentModels.release('chat');
    return null;
  },
  'release-search-models': async () => {
    await residentModels.release('search');
    return residentModels.isEmpty;
  },
  'embed-rag-batched': ({ id, model, texts }) => embedNativeRagBatched(model, texts, progressFor(id)),
  'embed-picture': ({ id, picture }) => embedPicture(picture, progressFor(id)),
  'prepare-speech-model': async ({ id, model }) => {
    await activateNativeSpeech(model, progressFor(id));
    return null;
  },
  'release-speech-model': () => releaseNativeSpeech(),
  'transcribe-speech': async ({ id, model, samples }) =>
    (await activateNativeSpeech(model, progressFor(id))).transcribe(samples),
  'count-chat-tokens': async ({ model, messages, tools, images }) =>
    (await tokenCounterFor(model)).count(messages, tools, images),
  'generate-chat': generateChat,
};

async function handleRequest(request: QueuedRequest): Promise<void> {
  try {
    workerLog.info('request', { id: request.id, type: request.type });
    // The table pairs each type with its own request; TypeScript cannot follow that through the lookup.
    const answer = ANSWERS[request.type] as (queued: QueuedRequest) => Promise<GpuWorkerResult>;
    worker.postMessage({ id: request.id, ok: true, result: await answer(request) });
  } catch (error) {
    const message = errorMessage(error, 'GPU worker failed').slice(0, MAX_WORKER_ERROR_CHARS);
    workerLog.error('request failed', { id: request.id, type: request.type, error: message });
    worker.postMessage({ id: request.id, ok: false, error: message });
  }
}

/** Stops the running generation, or remembers that a queued one was stopped. */
function interruptGeneration(target: string): void {
  if (activeGeneration?.id === target) {
    activeGeneration.interrupt();
    return;
  }

  interruptedBeforeStart.add(target);

  while (interruptedBeforeStart.size > MAX_REMEMBERED_INTERRUPTS) {
    interruptedBeforeStart.delete(interruptedBeforeStart.values().next().value as string);
  }
}

worker.addEventListener('message', (event) => {
  if (!isGpuWorkerRequest(event.data)) return;

  const request = event.data;

  // Stop must reach a generation that is running now, so it never waits in
  // the queue behind the very request it is meant to end.
  if (request.type === 'interrupt-chat') {
    interruptGeneration(request.target);
    return;
  }

  // Pipeline loading, embedding, release, and reconfiguration mutate one
  // runtime. Serialize them so a late release cannot tear down another request.
  queue = queue.then(
    () => handleRequest(request),
    () => handleRequest(request),
  );
});
