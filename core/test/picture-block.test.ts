import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { GNode } from '../src/graph/graph-entities.ts';
import { pictureFile } from '../src/graph/picture-block.ts';
import { statusNote } from '../src/tools/graph-read-rendering.ts';

const UUID = '00000000-0000-4000-8000-000000000001';

test('a picture block has a file of its own; other files and blocks have none', () => {
  assert.equal(pictureFile({ uuid: UUID, assetType: 'PNG' }), `assets/${UUID}.PNG`);
  for (const assetType of ['pdf', 'svg', 'png/../x.png', ''])
    assert.equal(pictureFile({ uuid: UUID, assetType }), undefined);
  assert.equal(pictureFile({ uuid: UUID }), undefined);
  assert.equal(pictureFile({ uuid: null, assetType: 'png' }), undefined);
});

test('a result line says that a block is a picture', () => {
  const block = { uuid: UUID, assetType: 'png', status: null } as GNode;
  assert.equal(statusNote(block), '  (picture)');
  assert.equal(statusNote({ ...block, status: 'Todo' }), '  (picture)  (status: Todo)');
  assert.equal(statusNote({ ...block, assetType: 'pdf' }), '');
});
