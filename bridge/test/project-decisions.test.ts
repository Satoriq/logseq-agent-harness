import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { GNode } from '../../core/src/graph/graph-entities.ts';
import { recordsOn, stateOn } from '../../core/src/projects/project-decisions.ts';
import { readDay, readFact, readRecord } from '../../core/src/projects/project-records.ts';
import type { ProjectRecord } from '../../core/src/projects/project-records.ts';
import { day, uuid } from './fixtures/project-graph.ts';

const NOTHING = new Map();
const ID = { paused: 1, reopened: 2, corrected: 3 };

function record(id: number, title: string, facts: string[] = [], place: Partial<GNode> = {}): ProjectRecord {
  const node = {
    ...{ id, uuid: uuid(id), title, tags: [], refs: [], props: new Map(), properties: [], parent: null },
    ...{ createdAt: day(6, 1), updatedAt: day(6, 1), ...place },
  } as unknown as GNode;
  const items = facts.map((text, index) => ({
    node: { ...node, id: id * 100 + index, uuid: uuid(id * 100 + index), title: text, props: new Map() } as GNode,
    depth: 1,
  }));
  return readRecord([{ node, depth: 0 }, ...items], NOTHING) as ProjectRecord;
}

const on = (when: string, knownBy = when) => ({ on: when, knownBy });
const texts = (records: readonly ProjectRecord[]): string[] => records.map(({ text }) => text);

const paused = record(ID.paused, 'Paused', [], { createdAt: day(3, 3), updatedAt: day(3, 3) });
const reopened = record(ID.reopened, 'Open again', [`Replaces: [[${uuid(ID.paused)}]]`], {
  createdAt: day(5, 10),
  updatedAt: day(5, 10),
});
const corrected = record(ID.corrected, 'Paused since February', [
  'From: 2026-02-20',
  `Corrects: [[${uuid(ID.paused)}]]`,
]);
const history = [paused, reopened, corrected];

test('paused in March, reopened in May, corrected in June: now, what I believed then, and what was true', () => {
  assert.deepEqual(texts(recordsOn(history, on('2026-06-15')).inForce), ['Open again']);

  const april = recordsOn(history, on('2026-04-01'));
  assert.deepEqual(texts(april.inForce), ['Paused'], 'later records do not change what was known then');
  assert.deepEqual(
    april.correctedLater.map(({ by }) => by.text),
    ['Paused since February'],
  );

  assert.deepEqual(texts(recordsOn(history, on('2026-02-25')).inForce), [], 'nothing was known in February');
  assert.deepEqual(texts(recordsOn(history, on('2026-02-25', '2026-06-15')).inForce), ['Paused since February']);
  assert.deepEqual(texts(recordsOn(history, on('2026-04-01', '2026-06-15')).inForce), ['Paused since February']);

  const now = recordsOn(history, on('2026-06-15'));
  assert.deepEqual(
    now.ended.map(({ record: { text }, end, by }) => [text, end, by?.text]),
    [['Paused since February', '2026-05-10', 'Open again']],
    '"We reopened in May" does not erase "We paused"',
  );
});

test('a decision from an imported meeting counts from the meeting, not from the day of the import', () => {
  const imported = record(4, 'Use the CLI', ['Recorded: Mar 12th, 2026']);
  assert.deepEqual(texts(recordsOn([imported], on('2026-04-01')).inForce), ['Use the CLI']);
  assert.deepEqual(texts(recordsOn([imported], on('2026-03-11')).inForce), []);
});

test('a decision made earlier than it was written, one that ends, and one that starts later', () => {
  const early = record(5, 'No peat', ['Decided: 2026-01-10']);
  assert.deepEqual(texts(recordsOn([early], on('2026-02-01', '2026-06-15')).inForce), ['No peat']);
  assert.deepEqual(texts(recordsOn([early], on('2026-02-01')).inForce), [], 'it was not on record yet');

  const trial = record(6, 'Water daily', ['From: 2026-06-05', 'Until: 2026-06-10']);
  assert.deepEqual(texts(recordsOn([trial], on('2026-06-04')).inForce), []);
  assert.deepEqual(texts(recordsOn([trial], on('2026-06-10')).inForce), ['Water daily']);
  assert.deepEqual(recordsOn([trial], on('2026-06-11')).ended[0]?.end, '2026-06-10');
});

test('the newest state counts, and an edited or unconfirmed line says so', () => {
  const first = record(7, 'Beds are empty', [], { createdAt: day(3, 1), updatedAt: day(3, 1) });
  const second = record(8, 'Seeds are in', ['Confirmed: no'], { createdAt: day(4, 2), updatedAt: day(4, 5) });
  assert.equal(stateOn([first, second], on('2026-03-20'))?.text, 'Beds are empty');
  assert.equal(stateOn([first, second], on('2026-06-01'))?.text, 'Seeds are in');
  assert.equal(second.isConfirmed, false);
  assert.equal(second.editedOn, '2026-04-05');
  assert.equal(first.editedOn, null);
  assert.equal(first.isConfirmed, true);
});

test('records that name each other in a circle still give an answer', () => {
  const left = record(9, 'Left', [`Corrects: [[${uuid(10)}]]`, `Replaces: [[${uuid(10)}]]`]);
  const right = record(10, 'Right', [`Corrects: [[${uuid(9)}]]`]);
  assert.deepEqual(texts(recordsOn([left, right], on('2026-06-15')).inForce), []);
  assert.doesNotThrow(() => stateOn([left, right], on('2026-06-15')));
});

test('dates and facts are read as people write them, and never guessed', () => {
  assert.equal(readDay('[[Nov 3rd, 2026]]'), '2026-11-03');
  assert.equal(readDay('3 March 2026'), '2026-03-03');
  assert.equal(readDay('2026-02-30'), null);
  assert.equal(readDay('next week'), null);
  assert.equal(readDay('March'), null);
  assert.deepEqual(readFact('why:: it is cheaper'), { fact: 'why', value: 'it is cheaper' });
  assert.deepEqual(readFact('Applies to: this draft'), { fact: 'appliesTo', value: 'this draft' });
  assert.equal(readFact('Note: call Ann'), null);
});
