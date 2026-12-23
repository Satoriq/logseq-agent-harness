import assert from 'node:assert/strict';
import test from 'node:test';
import { stateOfNotes } from '../evals/practice/graph-state.ts';
import { readPracticeNotes } from '../evals/practice/practice-notes.ts';
import { formatChatRecord, readChatRecord } from '../evals/work/chat-record.ts';
import { formatSources } from '../evals/work/work-report.ts';
import { reportRun, toSheetItem } from '../evals/work/work-scores.ts';
import { formatAttempt } from '../evals/work/work-show.ts';
import { readWorkTasks } from '../evals/work/work-tasks.ts';

const line = (type: string, content: unknown): string =>
  JSON.stringify({ type, message: { role: type, content }, version: '1' });

const RECORD = [
  JSON.stringify({ type: 'session-owner' }),
  line('user', 'Where is the key?'),
  line('assistant', [{ type: 'thinking', thinking: '', signature: 'x' }]),
  line('assistant', [{ type: 'tool_use', id: 'a', name: 'mcp__lsq__get_page', input: { title: 'Old fire station' } }]),
  line('user', [{ type: 'tool_result', tool_use_id: 'a', content: [{ type: 'text', text: 'long '.repeat(400) }] }]),
  line('assistant', [{ type: 'text', text: 'With Marlies.' }]),
  '',
].join('\n');

test('the record of a chat is shown as a person would read it', () => {
  const entries = readChatRecord(RECORD);
  assert.deepEqual(
    entries.map(({ who }) => who),
    ['user', 'call', 'result', 'model'],
  );
  assert.equal(entries[1]?.text, 'get_page {"title":"Old fire station"}');
  assert.match(formatChatRecord(entries), /… \(2000 characters\)/u);
  assert.doesNotMatch(formatChatRecord(entries, true), /… \(/u);
});

test('an attempt is shown with its checks, its cards and what is different in the graph', async () => {
  const notes = await readPracticeNotes();
  const task = (await readWorkTasks()).find(({ id }) => id === 'rejected-with-a-note');
  assert.ok(task);
  const start = stateOfNotes(notes);
  const [before] = [...start.blocks.values()].filter(
    ({ text }) => text === 'TODO' || text.startsWith('Magnetic strip'),
  );
  assert.ok(before);
  const moved = { ...before, position: before.position + 1 };
  const report = reportRun(
    task,
    {
      ...{ id: task.id, input: '', attempt: 2, replies: ['Done.'], error: null, steps: [], reads: [], nudges: 0 },
      cards: [{ tool: 'create_task', title: 'Add a task', answer: 'reject', outcome: 'rejected' }],
      changes: { pages: [], blocks: [{ before, after: { ...before, text: 'Magnetic strip for tools' } }] },
      ...{ isCutOff: false, seconds: 1, usage: {}, models: [] },
    },
    notes,
  );
  const text = formatAttempt(report, notes);
  assert.match(text, /rejected-with-a-note \(harness\), attempt 2: \d+ %/u);
  assert.match(text, /NO +.*anode/u);
  assert.match(text, /Add a task \(reject, rejected\)/u);
  assert.match(
    text,
    /~ \[Kestrel ideas\] Magnetic strip for the kitchen knives\n +now: \[Kestrel ideas\] Magnetic strip for tools/u,
  );

  // A block that only stands one place further down is no change that anybody made.
  const aside = reportRun(task, { ...report.run, changes: { pages: [], blocks: [{ before, after: moved }] } }, notes);
  assert.doesNotMatch(formatAttempt(aside, notes), /WHAT IS DIFFERENT/u);
});

test('an answer is followed back to its notes, and links that lead nowhere are named', async () => {
  const notes = await readPracticeNotes();
  const task = (await readWorkTasks()).find(({ id }) => id === 'no-stove');
  assert.ok(task);
  const uuid = (key: string): string => notes.blocksByKey.get(key)?.uuid ?? '';
  const got = [uuid('k-dec-heater-why')];

  const report = (reply: string) =>
    reportRun(
      task,
      {
        ...{ id: task.id, input: '', attempt: 1, replies: [reply], error: null, steps: [], cards: [], nudges: 0 },
        ...{ reads: [{ tool: 'get_page', uuids: got }], changes: { pages: [], blocks: [] } },
        ...{ isCutOff: false, seconds: 1, usage: {}, models: [] },
      },
      notes,
    );

  const good = report(
    `Too close to the wall ((${uuid('k-dec-heater-why')})), see [[Kestrel refit]] and [[May 13th, 2026]].`,
  );
  assert.deepEqual([good.namesSource, good.badLinks], [true, []]);
  // The line above a note comes with it.
  assert.deepEqual(report(`It says so ((${uuid('k-dec-heater')})).`).badLinks, []);

  const other = report(`It was the rain, see [[Garden]], [[Heat with a small wood stove]] and ((${uuid('n-tap')})).`);
  assert.deepEqual(
    [other.namesSource, other.badLinks],
    [false, ['[[Heat with a small wood stove]]', `((${uuid('n-tap')}))`]],
  );
  assert.match(formatSources([good, other]), /1 of 2 answers name a note.*\n.*in 1 attempts: no-stove \[\[Heat/u);
  assert.deepEqual(toSheetItem([good, other]).costs, {
    ...{ seconds: 1, steps: 0, 'failed steps': 0, cards: 0, 'asked first': 0, 'k tokens in': 0, 'k tokens out': 0 },
    ...{ 'bad links': 1, 'names a source': 0.5 },
  });
});
