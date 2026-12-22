import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ResidentModels } from '../src/engine/gpu/resident-models.ts';
import type { ResidentRole } from '../src/engine/gpu/resident-models.ts';

function setup() {
  const loaded = new Set<string>();
  const crowded: unknown[] = [];
  const models = new ResidentModels((error) => crowded.push(error));
  const activate = (role: ResidentRole, id: string, fails: () => boolean = () => false) =>
    models.activate({
      role,
      id,
      create: async () => {
        if (fails()) throw new Error('out of memory');

        loaded.add(id);
        return { id, dispose: () => void loaded.delete(id) };
      },
    });
  return { models, loaded, crowded, activate };
}

test('both search models stay loaded, and using one again does not load it again', async () => {
  const { loaded, activate, models } = setup();
  const first = await activate('search', 'notes');
  await activate('search', 'pictures');
  assert.deepEqual([...loaded], ['notes', 'pictures']);
  assert.equal(await activate('search', 'notes'), first);
  assert.equal(models.isEmpty, false);
  assert.equal(await models.release('search'), true);
  assert.deepEqual([...loaded], []);
  assert.equal(models.isEmpty, true);
});

test('a chat model gets the GPU alone, and a search after it takes the GPU back', async () => {
  const { loaded, activate } = setup();
  await activate('search', 'notes');
  await activate('search', 'pictures');
  await activate('chat', 'small chat');
  assert.deepEqual([...loaded], ['small chat']);
  await activate('chat', 'other chat');
  assert.deepEqual([...loaded], ['other chat']);
  await activate('search', 'notes');
  assert.deepEqual([...loaded], ['notes']);
});

test('a model that does not fit next to the others gets one try with the GPU to itself', async () => {
  const { loaded, crowded, activate } = setup();
  await activate('search', 'notes');
  await activate('search', 'pictures', () => loaded.size > 0);
  assert.deepEqual([...loaded], ['pictures']);
  assert.equal(crowded.length, 1);
});

test('a model that fails alone is a plain error', async () => {
  const { crowded, activate } = setup();
  await assert.rejects(
    activate('search', 'notes', () => true),
    /out of memory/,
  );
  assert.equal(crowded.length, 0);
});
