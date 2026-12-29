import assert from 'node:assert/strict';
import { test } from 'node:test';
import { LocalModels, localModelsBySize } from '../src/app/browser-local/local-models.ts';
import { NATIVE_CHAT_MODELS, RETIRED_CHAT_MODELS } from '../src/engine/gpu/native-chat-models-constants.ts';

const fileUrl = (id: string): string => `https://huggingface.co/${id}/resolve/main/config.json`;

test('files of retired chat models are deleted at the start, and offered models are kept', async (t) => {
  const kept = fileUrl(NATIVE_CHAT_MODELS[0].id);
  const entries = new Set([kept, ...RETIRED_CHAT_MODELS.map(({ id }) => fileUrl(id))]);
  const cache = {
    keys: async () => [...entries].map((url) => ({ url })),
    delete: async ({ url }: { url: string }) => entries.delete(url),
  };
  const original = Object.getOwnPropertyDescriptor(globalThis, 'caches');
  Object.defineProperty(globalThis, 'caches', { configurable: true, value: { open: async () => cache } });
  t.after(() => {
    if (original) Object.defineProperty(globalThis, 'caches', original);
    else Reflect.deleteProperty(globalThis, 'caches');
  });

  await new LocalModels({ unload: async () => undefined, onInstalledChange: () => undefined }).ready();

  assert.deepEqual([...entries], [kept]);
});

test('the settings list chat models from small to big, and the default model stays the same', () => {
  const labels = localModelsBySize(NATIVE_CHAT_MODELS).map(({ label }) => label);

  assert.deepEqual(labels, ['Qwen3 0.6B', 'Qwen3.5 0.8B', 'Qwen3.5 2B']);
  assert.equal(NATIVE_CHAT_MODELS[0].id, 'onnx-community/Qwen3.5-0.8B-ONNX');
});
