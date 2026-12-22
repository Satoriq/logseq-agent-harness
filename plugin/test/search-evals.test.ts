import assert from 'node:assert/strict';
import { test } from 'node:test';
import { isUuid } from '../../core/src/shared/guards.ts';
import { flattenBlocks, parseNotes, readEvalNotes } from '../evals/eval-notes.ts';
import { readEvalQuestions, resolveQuestions } from '../evals/eval-questions.ts';
import type { QuestionFile } from '../evals/eval-questions.ts';
import { EVAL_LANGUAGES, EVAL_UUID_PREFIX } from '../evals/evals-constants.ts';
import { chanceOfLuck, compareAnswers, likelyRange, scoreQuestion, summarize } from '../evals/search-scores.ts';

/** Search always shows a block up to this length as a whole. */
const ONE_PART_CHARS = 600;

const SMALL_NOTES = `# Boat #private

- Engine ^engine
  - Oil every 50 hours ^oil
  - TODO Buy a [[Filter]] ^filter
- Sails ^sails
`;

function smallNotes() {
  const pages = parseNotes(SMALL_NOTES, 'english');
  const blocks = pages.flatMap((page) => flattenBlocks(page.blocks));
  return { pages, blocksByKey: new Map(blocks.map((block) => [block.key ?? '', block])) };
}

type SmallEntry = NonNullable<QuestionFile[string]>[number];

function smallQuestion(fields: Partial<SmallEntry>) {
  const entry = { id: 'one', question: 'oil?', answers: [], ...fields };
  const [question] = resolveQuestions({ exact: [entry] }, 'english', smallNotes());
  assert.ok(question);
  return question;
}

const uuidOf = (key: string): string => smallNotes().blocksByKey.get(key)?.uuid ?? '';

test('the example notes and questions fit together', async () => {
  const notes = await readEvalNotes();
  const questions = await readEvalQuestions(notes);
  const uuids = notes.pages.flatMap((page) => flattenBlocks(page.blocks)).map(({ uuid }) => uuid);
  assert.ok(uuids.every((uuid) => isUuid(uuid) && uuid.startsWith(EVAL_UUID_PREFIX)));
  assert.equal(new Set(uuids).size, uuids.length);
  assert.equal(new Set(notes.pages.map(({ title }) => title)).size, notes.pages.length);
  assert.ok(
    questions.every(
      ({ kind, answers, hidden }) => (kind === 'private' ? hidden : answers).length > 0 || kind === 'unanswerable',
    ),
  );
  assert.deepEqual([...new Set(questions.map(({ language }) => language))], [...EVAL_LANGUAGES]);
});

test('an answer in a note that is found in parts names the words to look for', async () => {
  const questions = await readEvalQuestions(await readEvalNotes());
  const unclear = questions.filter(({ answers }) =>
    answers.flat().some(({ block, shows }) => shows === null && block.text.length > ONE_PART_CHARS),
  );
  assert.deepEqual(
    unclear.map(({ id }) => id),
    [],
  );
});

test('an outline keeps its nesting, tasks, tags and keys', () => {
  const [page] = smallNotes().pages;
  assert.deepEqual([page?.title, page?.tags, page?.isJournal], ['Boat', ['private'], false]);
  assert.deepEqual(
    page?.blocks.map(({ text, children }) => [text, children.length]),
    [
      ['Engine', 2],
      ['Sails', 0],
    ],
  );
  const filter = smallNotes().blocksByKey.get('filter');
  assert.deepEqual([filter?.text, filter?.status], ['Buy a [[Filter]]', 'Todo']);
});

test('a block keeps its UUID until its own text or place changes', () => {
  const [changed] = parseNotes(SMALL_NOTES.replace('Sails', 'Two sails'), 'english');
  assert.equal(changed?.blocks[0]?.uuid, uuidOf('engine'));
  assert.notEqual(changed?.blocks[1]?.uuid, uuidOf('sails'));
});

test('a question may only name notes that exist', () => {
  assert.throws(() => smallQuestion({ answers: ['anchor'] }), /names \^anchor/u);
});

test('an answer counts at its own block and inside its parent, the first place wins', () => {
  const question = smallQuestion({ answers: ['oil', 'filter'], related: ['sails'] });
  const score = scoreQuestion(question, [
    { uuid: 'unknown', text: 'Block: Rope' },
    { uuid: uuidOf('sails'), text: 'Block: Sails' },
    { uuid: uuidOf('engine'), text: 'Block: Engine\n\nDirect children / answer context:\n- Oil every 50  hours' },
  ]);
  assert.deepEqual([score.firstRank, score.answersFound, score.answersWanted, score.others], [3, 1, 2, 1]);
  assert.deepEqual(
    score.missing.flat().map(({ block }) => block.key),
    ['filter'],
  );
});

test('any note of a list inside the answers will do', () => {
  const question = smallQuestion({ answers: [['oil', 'filter'], 'sails'] });
  const score = scoreQuestion(question, [{ uuid: uuidOf('filter'), text: '' }]);
  assert.deepEqual([score.firstRank, score.answersFound, score.answersWanted], [1, 1, 2]);
});

test('the wrong part of a long note is no answer', () => {
  const question = smallQuestion({ answers: [{ note: 'oil', shows: '50 hours' }] });
  const found = (text: string) => scoreQuestion(question, [{ uuid: uuidOf('oil'), text }]);
  assert.deepEqual([found('Oil every').firstRank, found('Oil every').others], [null, 0]);
  assert.equal(found('every 50 hours').firstRank, 1);
  assert.throws(() => smallQuestion({ answers: [{ note: 'oil', shows: 'Buy' }] }), /must be in \^oil/u);
});

test('the likely range is wide for a few questions and narrow for many', () => {
  const rounded = ({ low, high }: { low: number; high: number }) => [low, high].map((share) => share.toFixed(2));
  assert.deepEqual(rounded(likelyRange(0.8, 10)), ['0.49', '0.94']);
  assert.deepEqual(rounded(likelyRange(0.8, 300)), ['0.75', '0.84']);
  assert.deepEqual(rounded(likelyRange(1, 20)), ['0.84', '1.00']);
});

test('a change counts as luck until nearly all questions go one way', () => {
  assert.equal(chanceOfLuck(3, 3), 1);
  assert.equal(chanceOfLuck(1, 0), 1);
  assert.equal(chanceOfLuck(9, 1).toFixed(3), '0.021');
  assert.equal(chanceOfLuck(1, 9), chanceOfLuck(9, 1));
});

test('a private note is a leak by its UUID and by its text in another note', () => {
  const question = smallQuestion({ hidden: ['oil', 'filter'] });
  const leaked = scoreQuestion(question, [
    { uuid: uuidOf('oil'), text: '' },
    { uuid: 'unknown', text: 'Block: buy a Filter' },
  ]).leaked;
  assert.deepEqual(
    leaked.map(({ key }) => key),
    ['oil', 'filter'],
  );
  assert.deepEqual(scoreQuestion(question, [{ uuid: uuidOf('sails'), text: 'Sails' }]).leaked, []);
});

test('the summary leaves questions without an answer out of the quality numbers', () => {
  const answered = scoreQuestion(smallQuestion({ answers: ['oil'] }), [{ uuid: uuidOf('oil'), text: '' }]);
  const unanswerable = scoreQuestion(smallQuestion({}), [{ uuid: 'unknown', text: 'Rope' }]);
  assert.deepEqual(summarize([answered, unanswerable]), {
    questions: 2,
    firstRight: 1,
    found: 1,
    reciprocalRank: 1,
    others: 0.5,
  });
});

test('more answers beat a better place, and other notes never hide a lost answer', () => {
  const base = { firstRank: 2, answersFound: 1, others: 3 };
  assert.equal(compareAnswers({ ...base, answersFound: 2, firstRank: 4 }, base), 1);
  assert.equal(compareAnswers({ ...base, firstRank: null, answersFound: 0, others: 0 }, base), -1);
  assert.equal(compareAnswers({ ...base, firstRank: 1, others: 5 }, base), 1);
  assert.equal(compareAnswers({ ...base, others: 0 }, base), 0);
});
