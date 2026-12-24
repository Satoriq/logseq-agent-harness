import assert from 'node:assert/strict';
import { test } from 'node:test';
import { conditionHolds, ConditionError, conditionProblem, usesClock } from '../../core/src/jobs/condition/index.ts';
import type { ConditionBlock, ConditionView } from '../../core/src/jobs/condition/index.ts';

const NOW = new Date(2026, 11, 24, 9, 30).getTime();
const block = (text: string, status: string | null = null): ConditionBlock => ({
  ...{ text, status, tags: ['Client'], assignees: ['Tom'], properties: new Map([['price', ['12']]]) },
});
const VIEW: ConditionView = {
  note: { ...block('Pay the invoice', 'Done'), isPage: false, createdAt: null, changedAt: NOW - 600_000, children: [] },
  page: {
    ...{ title: 'Baxter', tags: ['Project'], status: null, assignees: [], properties: new Map() },
    ...{ isJournal: false, isToday: false, changedAt: NOW - 600_000 },
    blocks: [block('a', 'Todo'), block('b', 'Doing'), block('c')],
  },
  now: NOW,
};
const holds = (code: string): boolean => conditionHolds(code, VIEW);

test('conditions read notes, pages and the clock', () => {
  for (const code of [
    'note.status === "Done" && has(note.tags, "#client".slice(1))',
    "contains(note.text, 'INVOICE') || false",
    'page.blocks.filter(b => b.status !== null).length === 2',
    'page.blocks.some((b, index) => index === 1 && b.text === "b")',
    'const open = page.blocks.filter(b => b.status); // tasks\nconst most = 5;\nreturn open.length < most;',
    'minutesSince(note.changedAt) >= 10 && minutesSince(note.changedAt) < 11',
    'now.weekday === "Thursday" && now.hour >= 9 && now.date === "2026-12-24"',
    'has(note.properties["Price"], "12") && note.properties.none.length === 0',
    '!has(note.assignees, "AI") ? words(note.text) === 3 : false',
    'note.createdAt == null && (note.children[0]?.text ?? "none") === "none"',
    '1 + 2 * 3 === 7 && -1 < 0 && !(2 > 3)',
  ]) {
    assert.equal(holds(code), true, code);
  }
  assert.equal(holds('page.isJournal'), false);
});

test('code reaches nothing but the notes it was given', () => {
  for (const code of [
    'process.env',
    'globalThis',
    'fetch("https://example.com")',
    'require("fs")',
    'import("fs")',
    'note.constructor',
    'note["constructor"]',
    'note["__proto__"]',
    'note.text.constructor("return process")()',
    'note.tags.map.constructor("x")',
    '(x => x).constructor',
    'note.tags.map(x => x.constructor)',
    'has.constructor("x")',
    'note.properties.constructor("x")',
    'note.text = "x"',
    'this',
    'new Date()',
    'const note = 1; return note;',
    '`${note.text}`',
    '/(a+)+$/.test(note.text)',
  ]) {
    assert.throws(() => holds(code), ConditionError, code);
  }
});

test('code that works too long, nests too deep or never ends its text is refused', () => {
  const many = `[${'1,'.repeat(900)}]`;
  const huge = 'const a = note.text.split("").map(x => "0123456789".split("")); return ';
  const nested = `${'a.map(b => '.repeat(6)}1${')'.repeat(6)}`;
  for (const code of [
    `${many}.map(a => ${many}.some(b => b > 2))`,
    `${huge}${nested}`,
    `${'('.repeat(100)}1${')'.repeat(100)}`,
    `1${' + 1'.repeat(2_000)}`,
    '"open',
    '',
  ]) {
    assert.throws(() => holds(code), ConditionError, code.slice(0, 40));
  }
});

test('a message never carries the text of a note', () => {
  for (const code of ['note[note.text]', 'note.tags[note.text]', 'note.text[note.text]()', 'page[note.text + "x"]']) {
    assert.throws(
      () => holds(code),
      (error: Error) => error instanceof ConditionError && !error.message.includes('invoice'),
      code,
    );
  }
});

test('a problem names its line, and the clock is noticed', () => {
  assert.equal(conditionProblem('const a = 1;\nreturn nte.text;'), 'Line 2: there is no “nte”.');
  // The left side is false for the example, so running it would not find these.
  for (const code of [
    'note.isPage && nte.text',
    'note.isPage && note.tag',
    'note.isPage && page.blocks.some(b => c)',
  ]) {
    assert.match(conditionProblem(code) ?? '', /there is no/u, code);
  }

  assert.equal(conditionProblem('note.isPage'), null);
  assert.equal(usesClock('minutesSince(page.changedAt) > 1'), true);
  assert.equal(usesClock('contains(note.text, "know")'), false);
});
