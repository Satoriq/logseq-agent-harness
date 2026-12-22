import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { test } from 'node:test';
import type { TestContext } from 'node:test';
import { modelCacheUrl } from '../src/engine/gpu/model-install.ts';
import { loadWithSeparatedWeights } from '../src/engine/gpu/separated-model-load.ts';
import type { SeparatedSessionOptions } from '../src/engine/gpu/separated-model-load.ts';
import type { ModelFileCache, TransformersRuntime } from '../src/engine/gpu/transformers-runtime.ts';

const sizeBytes = (length: number): number[] => [(length % 128) + 128, Math.floor(length / 128)];
const WEIGHT_BYTES = 2_000;
const tensor = [0x4a, ...sizeBytes(WEIGHT_BYTES), ...new Array<number>(WEIGHT_BYTES).fill(7)];
const graph = [0x2a, ...sizeBytes(tensor.length), ...tensor];
/** An ONNX file with one large weight inside. */
const modelFile = Uint8Array.from([0x3a, ...sizeBytes(graph.length), ...graph]);

const manifest = {
  id: 'onnx-community/Test-ONNX',
  revision: 'abc1234',
  commit: 'abc1234def0000000000000000000000000000ab',
  files: [
    {
      path: 'onnx/model_q4f16.onnx',
      size: modelFile.byteLength,
      sha256: createHash('sha256').update(modelFile).digest('hex'),
    },
  ],
};
const url = modelCacheUrl(manifest, manifest.files[0]!);

function useFakeBrowser(t: TestContext, options: { installed: boolean }) {
  const files = new Map<string, Uint8Array<ArrayBuffer>>(options.installed ? [[url, modelFile]] : []);
  const cache = {
    keys: async () => [...files.keys()].map((key) => ({ url: key })),
    match: async (key: string) => (files.has(key) ? new Response(files.get(key)) : undefined),
    put: async (key: string, response: Response) => void files.set(key, new Uint8Array(await response.arrayBuffer())),
  };
  const verified = { put: async () => undefined };
  const requests: string[] = [];
  const original = { caches: Object.getOwnPropertyDescriptor(globalThis, 'caches'), fetch: globalThis.fetch };
  Object.defineProperty(globalThis, 'caches', {
    configurable: true,
    value: { open: async (name: string) => (name === 'transformers-cache' ? cache : verified) },
  });
  globalThis.fetch = async (input) => {
    requests.push(String(input));
    return new Response(modelFile);
  };
  t.after(() => {
    globalThis.fetch = original.fetch;
    if (original.caches) Object.defineProperty(globalThis, 'caches', original.caches);
    else Reflect.deleteProperty(globalThis, 'caches');
  });
  return { files, requests };
}

const runtime = () =>
  ({ env: { useCustomCache: false, customCache: null } }) as unknown as Pick<TransformersRuntime, 'env'>;

async function graphFrom(cache: ModelFileCache | null): Promise<number> {
  const response = await cache?.match(url);
  return (await response?.arrayBuffer())?.byteLength ?? 0;
}

test('an installed model is loaded offline as a small graph plus its own file, which stays as it was', async (t) => {
  const { files, requests } = useFakeBrowser(t, { installed: true });
  const { env } = runtime();
  let options: SeparatedSessionOptions | undefined;
  const result = await loadWithSeparatedWeights({
    runtime: { env },
    manifest,
    load: async (sessionOptions) => {
      options = sessionOptions;
      assert.equal(env.useCustomCache, true);
      assert.ok((await graphFrom(env.customCache)) < 200);
      assert.deepEqual(sessionOptions.externalData[0]?.data, modelFile);
      return 'model';
    },
  });
  assert.equal(result, 'model');
  assert.deepEqual(requests, []);
  assert.deepEqual(files.get(url), modelFile);
  assert.equal(options?.externalData[0]?.data.byteLength, 0, 'the file buffer is freed after loading');
  assert.equal(env.useCustomCache, false);
});

test('a missing model is downloaded once from its pinned commit, checked and then loaded', async (t) => {
  const { files, requests } = useFakeBrowser(t, { installed: false });
  const progress: number[] = [];
  await loadWithSeparatedWeights({
    runtime: runtime(),
    manifest,
    onProgress: (report) => progress.push(report.progress ?? 0),
    load: async () => 'model',
  });
  assert.equal(requests.length, 1);
  assert.ok(requests[0]?.includes(manifest.commit));
  assert.deepEqual(files.get(url), modelFile);
  assert.equal(progress.at(-1), 100);
});

test('a failed load puts the normal model cache back', async (t) => {
  useFakeBrowser(t, { installed: true });
  const { env } = runtime();
  const load = async () => Promise.reject(new Error('no GPU'));
  await assert.rejects(loadWithSeparatedWeights({ runtime: { env }, manifest, load }), /no GPU/);
  assert.equal(env.useCustomCache, false);
  assert.equal(env.customCache, null);
});
