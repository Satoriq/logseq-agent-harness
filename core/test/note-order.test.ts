import assert from 'node:assert/strict';
import { test } from 'node:test';
import { toNode } from '../src/graph/graph-entities.ts';
import type { GNode } from '../src/graph/graph-entities.ts';
import { newestFirst } from '../src/tools/note-order.ts';

/** A line written on `written`, on the journal page of `day` or on an ordinary page. */
function line(id: number, written: string, day?: number): GNode {
  const page = { 'db/id': id + 100, 'block/title': 'Page', ...(day ? { 'block/journal-day': day } : {}) };
  const node = toNode(
    {
      ...{ 'db/id': id, 'block/title': `Line ${id}`, 'block/page': { 'db/id': page['db/id'] } },
      'block/created-at': new Date(`${written}T12:00:00`).getTime(),
      'block/parent': { ...page, 'block/name': 'page' },
    },
    new Map(),
  );
  assert.ok(node);
  return node;
}

const order = (nodes: readonly GNode[], canReadPage = true): number[] =>
  newestFirst(nodes, () => canReadPage).map(({ id }) => id);

test('a line counts for the day of its journal, and one on another page for the day it was written', () => {
  const lateEntryForOldDay = line(1, '2026-11-20', 20_261_101);
  const ordinary = line(2, '2026-11-10');
  const recentDay = line(3, '2026-11-15', 20_261_115);
  assert.deepEqual(order([lateEntryForOldDay, ordinary, recentDay]), [3, 2, 1]);
});

test('lines of one day go by the time they were written', () => {
  const [first, second] = [line(1, '2026-11-15', 20_261_115), line(2, '2026-11-16', 20_261_115)];
  assert.deepEqual(order([first, second]), [2, 1]);
});

test('the place of a line does not tell which day a hidden journal is', () => {
  const onHiddenDay = line(1, '2026-11-20', 20_261_101);
  const ordinary = line(2, '2026-11-10');
  assert.deepEqual(order([ordinary, onHiddenDay], false), [1, 2]);
});
