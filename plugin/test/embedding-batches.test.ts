import assert from 'node:assert/strict';
import { test } from 'node:test';
import { embedInBatches } from '../src/engine/gpu/embedding-batches.ts';

test('texts of similar length share a batch, and the vectors come back in the order of the texts', async () => {
  const batches: string[][] = [];
  const counts: number[] = [];
  const vectors = await embedInBatches(['a long text here', 'b', 'a middle one', 'cc', 'ddd'], {
    batchSize: 2,
    embed: async (batch) => {
      batches.push([...batch]);
      return batch.map((text) => [text.length]);
    },
    onEmbedded: (count) => counts.push(count),
  });
  assert.deepEqual(batches, [['b', 'cc'], ['ddd', 'a middle one'], ['a long text here']]);
  assert.deepEqual(vectors, [[16], [1], [12], [2], [3]]);
  assert.deepEqual(counts, [2, 4, 5]);
  assert.deepEqual(await embedInBatches([], { batchSize: 2, embed: async () => [] }), []);
  await assert.rejects(embedInBatches(['a', 'b'], { batchSize: 2, embed: async () => [[1]] }), /too few vectors/u);
});
