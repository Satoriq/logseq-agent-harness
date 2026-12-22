import { PERCENT } from '../../../../core/src/shared/units.ts';
import { installModel, isInstalled, modelCacheUrl, modelInstallState } from './model-install.ts';
import type { NativeModelProgress } from './native-chat-types.ts';
import { NATIVE_MODEL_VERIFICATION_CACHE } from './native-model-fetch.ts';
import type { NativeModelManifest } from './native-model-manifests.ts';
import { NATIVE_TRANSFORMERS_CACHE_KEY } from './native-models.ts';
import { separateOnnxWeights } from './onnx-weights.ts';
import { nativeError } from './transformers-runtime.ts';
import type { ModelFileCache, TransformersRuntime } from './transformers-runtime.ts';

/** Loads a single-file model with its weights handed to the runtime separately (see `onnx-weights.ts`). */

export type SeparatedSessionOptions = { externalData: { path: string; data: Uint8Array }[] };

export type SeparatedModelLoad<Loaded> = {
  runtime: Pick<TransformersRuntime, 'env'>;
  manifest: NativeModelManifest;
  onProgress?: ((progress: NativeModelProgress) => void) | undefined;
  load(sessionOptions: SeparatedSessionOptions): Promise<Loaded>;
};

/** `transfer` is newer than the language version this project compiles for. */
type TransferableBuffer = ArrayBuffer & { transfer?(byteLength: number): ArrayBuffer };

type LoadRequest = Pick<SeparatedModelLoad<unknown>, 'manifest' | 'onProgress'>;

/** Downloads a model that isn't complete yet; an installed one needs no network. */
async function ensureInstalled({ manifest, onProgress }: LoadRequest, cache: Cache): Promise<void> {
  if (isInstalled(await modelInstallState(manifest, cache))) return;

  await installModel(manifest, {
    cache,
    verified: await globalThis.caches.open(NATIVE_MODEL_VERIFICATION_CACHE).catch(() => null),
    fetcher: (url, init) => globalThis.fetch(url, init),
    onProgress: ({ bytes, totalBytes, file }) =>
      onProgress?.({
        status: 'progress',
        file,
        loaded: bytes,
        total: totalBytes,
        progress: (bytes / totalBytes) * PERCENT,
      }),
  });
}

function onnxFileUrl(manifest: NativeModelManifest): string {
  const [file, ...others] = manifest.files.filter(({ path }) => path.endsWith('.onnx'));
  if (file === undefined || others.length > 0) throw nativeError('expected a model with one ONNX file');

  return modelCacheUrl(manifest, file);
}

/** The model cache, answering one address with other bytes; what is stored stays the verified file. */
function cacheWithGraph(cache: Cache, url: string, graph: Uint8Array<ArrayBuffer>): ModelFileCache {
  return {
    match: async (name) =>
      name === url
        ? new Response(graph, { headers: { 'content-length': String(graph.byteLength) } })
        : cache.match(name),
    put: (name, response) => cache.put(name, response),
  };
}

export async function loadWithSeparatedWeights<Loaded>(options: SeparatedModelLoad<Loaded>): Promise<Loaded> {
  const { env } = options.runtime;
  const cache = await globalThis.caches.open(NATIVE_TRANSFORMERS_CACHE_KEY);
  await ensureInstalled(options, cache);
  const url = onnxFileUrl(options.manifest);
  const stored = await cache.match(url);
  if (stored === undefined) throw nativeError('the installed model file is missing');

  const data = new Uint8Array(await stored.arrayBuffer());
  const path = url.slice(url.lastIndexOf('/') + 1);
  env.customCache = cacheWithGraph(cache, url, separateOnnxWeights(data, path).graph);
  env.useCustomCache = true;

  try {
    return await options.load({ externalData: [{ path, data }] });
  } finally {
    env.useCustomCache = false;
    env.customCache = null;
    // The weights are on the GPU now. Emptying the file's buffer frees it at once, not at some later cleanup.
    (data.buffer as TransferableBuffer).transfer?.(0);
  }
}
