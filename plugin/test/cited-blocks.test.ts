import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { GNode } from '../../core/src/graph/graph-entities.ts';
import { citedPlace } from '../src/app/cited-block.ts';
import type { EditorPort } from '../src/contracts/plugin-contracts.ts';
import { CitedBlocks, openCitedBlock } from '../src/shared/markdown-renderer/cited-blocks.ts';

const FIRST = '00000000-0000-4000-8000-000000000001';
const SECOND = '00000000-0000-4000-8000-00000000000a';

const node = (patch: Partial<GNode>): GNode =>
  ({ id: 1, uuid: FIRST, title: '', parentId: null, pageId: null, parent: null, ...patch }) as GNode;

test('a block keeps its number, however its id is written', () => {
  const cited = new CitedBlocks();
  assert.deepEqual(
    [SECOND, FIRST, SECOND.toUpperCase()].map((uuid) => cited.numberOf(uuid)),
    [1, 2, 1],
  );
  assert.deepEqual(cited.list, [
    { uuid: SECOND, number: 1 },
    { uuid: FIRST, number: 2 },
  ]);
});

test('a nested block opens at the block above it, and never at its page', () => {
  const page = node({ id: 1, uuid: 'page', title: 'Garden' });
  const top = node({ id: 2, uuid: FIRST, title: 'Pond', parentId: 1, pageId: 1, parent: page });
  const nested = node({ id: 3, uuid: SECOND, title: 'Black\nliner', parentId: 2, pageId: 1, parent: top });
  assert.deepEqual(citedPlace(top), { openUuid: FIRST, label: 'Pond · Garden' });
  assert.deepEqual(citedPlace(nested), { openUuid: FIRST, label: 'Black liner · Garden' });
});

test('a citation still opens the block when Logseq cannot look it up', async () => {
  const opened: (string | undefined)[][] = [];
  const editor = { openBlock: (...uuids: string[]) => opened.push(uuids) } as unknown as EditorPort;
  await openCitedBlock(editor, SECOND);
  await openCitedBlock({ ...editor, citedBlock: () => Promise.reject(new Error('closed')) }, SECOND);
  await openCitedBlock({ ...editor, citedBlock: () => Promise.resolve({ openUuid: FIRST, label: '' }) }, SECOND);
  await openCitedBlock({ ...editor, citedBlock: () => Promise.resolve({ openUuid: SECOND, label: '' }) }, SECOND);
  assert.deepEqual(opened, [[SECOND], [SECOND], [FIRST, SECOND], [SECOND]], 'a nested block is selected in its parent');
});
