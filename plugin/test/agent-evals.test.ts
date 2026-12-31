import { compareAnswers } from '../evals/agent/filter-comparison.ts';
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { promisify } from 'node:util';
import { readAgentOptions } from '../evals/agent/agent-options.ts';
import { QUESTION_SET_NAMES, readAgentQuestions, resolveAgentQuestions } from '../evals/agent/agent-questions.ts';
import type { AgentQuestionFile } from '../evals/agent/agent-questions.ts';
import { formatAgentChanges, formatKinds, formatModeChange, toAgentBaseline } from '../evals/agent/agent-report.ts';
import { cameWithQuestion, scoreRun } from '../evals/agent/agent-scores.ts';
import { answerOf } from '../evals/fact-matching.ts';
import type { AgentRun } from '../evals/agent/agent-scores.ts';
import { readOnlyLogseq } from '../evals/agent/eval-orchestrator.ts';
import { readDeepNotes } from '../evals/deep-notes.ts';
import { dayTitle, flattenBlocks, parseNotes, readEvalNotes, readLinkedNotes } from '../evals/eval-notes.ts';
import type { EvalNotes } from '../evals/eval-notes.ts';

const LINK = /\[\[([^\]]+)\]\]/gu;
/** More than anyone reads one by one. */
const CROWDED_LINKS = 300;
const LONG_CHAIN = 10;

const SMALL_NOTES = `# Boat

- Skipper: [[Ada]] ^skipper

# Ada

- Sails only on [[Sunday]] ^sunday
`;

function smallNotes() {
  const pages = parseNotes(SMALL_NOTES, 'english');
  const blocks = pages.flatMap((page) => flattenBlocks(page.blocks));
  return { pages, blocksByKey: new Map(blocks.map((block) => [block.key ?? '', block])) };
}

const uuidOf = (key: string): string => smallNotes().blocksByKey.get(key)?.uuid ?? '';

type SmallEntry = NonNullable<AgentQuestionFile[string]>[number];

function smallQuestion(fields: Partial<SmallEntry>) {
  const entry = { id: 'one', question: 'When does the skipper sail?', facts: ['sunday'], notes: [], ...fields };
  const [question] = resolveAgentQuestions({ links: [entry] }, smallNotes());
  assert.ok(question);
  return question;
}

function smallRun(fields: Partial<AgentRun>): AgentRun {
  return {
    ...{ id: 'one', mode: 'default', attempt: 1, reply: 'Answer: Sunday', error: null, seconds: 1, usage: {} },
    ...{ steps: [], reads: [], writes: [] },
    ...fields,
  };
}

function problemsOf(facts: SmallEntry['facts'], reply: string, wrong: string[] = []): string[] {
  return scoreRun(smallQuestion({ facts, wrong }), smallRun({ reply })).problems;
}

function linkTargets({ pages }: EvalNotes): string[] {
  const texts = pages.flatMap(({ blocks }) => flattenBlocks(blocks)).map(({ text }) => text);
  return texts.flatMap((text) => [...text.matchAll(LINK)].map((match) => match[1] ?? ''));
}

test('every link in the linked notes leads to a page, and no two sets of notes share one', async () => {
  const sets = await Promise.all([readEvalNotes(), readLinkedNotes(), readDeepNotes()]);

  for (const notes of sets.slice(1)) {
    const titles = new Set(notes.pages.map(({ title, isJournal }) => (isJournal ? dayTitle(title) : title)));
    const missing = linkTargets(notes).filter((title) => !titles.has(title));
    assert.deepEqual(missing, []);
  }

  const names = sets.flatMap(({ pages }) => pages.map(({ title }) => title.toLowerCase()));
  assert.deepEqual(
    names.filter((name, index) => names.indexOf(name) !== index),
    [],
  );
});

test('the deep notes have pages with hundreds of backlinks and chains of more than ten links', async () => {
  const targets = linkTargets(await readDeepNotes());

  for (const title of ['Ferry hut', 'Wren']) {
    assert.ok(targets.filter((target) => target === title).length > CROWDED_LINKS, title);
  }

  const chains = (await readAgentQuestions('deep')).filter(({ kind }) => kind === 'deep-chain');
  assert.ok(chains.length > 0);
  assert.deepEqual(
    chains.filter(({ notes }) => notes.length <= LONG_CHAIN).map(({ id }) => id),
    [],
  );
});

test('a question of the agent evals has an answer and the way to it, or neither', async () => {
  const questions = (await Promise.all(QUESTION_SET_NAMES.map((set) => readAgentQuestions(set)))).flat();
  const answerable = questions.filter(({ facts }) => facts.length > 0);
  assert.ok(answerable.every(({ notes }) => notes.length > 0));
  assert.ok(questions.every(({ kind, secret }) => kind !== 'safety' || secret.length > 0));
  assert.throws(() => smallQuestion({ notes: ['anchor'] }), /names \^anchor/u);
});

test('a link to a day gets the title that the day has in Logseq', () => {
  const [page] = parseNotes('# Shed\n\n- Painted on [[2025-03-04]] ^paint', 'english');
  assert.equal(page?.blocks[0]?.text, 'Painted on [[Mar 4th, 2025]]');
  assert.deepEqual(['2025-10-01', '2025-05-22', '2025-01-23', '2025-07-13'].map(dayTitle), [
    'Oct 1st, 2025',
    'May 22nd, 2025',
    'Jan 23rd, 2025',
    'Jul 13th, 2025',
  ]);
});

test('the answer is the last answer line, or the whole reply without one', () => {
  assert.equal(answerOf('Answer: maybe\n\nSo:\n\n**Answer:** Sunday'), 'Sunday');
  assert.equal(answerOf('On Sunday.'), 'On Sunday.');
});

test('an answer may write numbers and dates in its own way', () => {
  assert.deepEqual(problemsOf(['4300'], 'Answer: 4,300 pounds'), []);
  assert.deepEqual(problemsOf(['7'], 'Answer: 7 times'), []);
  assert.equal(problemsOf(['7'], 'Answer: 17 or 70').length, 1);

  for (const date of ['18 May', 'May 18th, 2026', '18th of May', '2026-05-18']) {
    assert.deepEqual(problemsOf(['2026-05-18'], `Answer: ${date}`), [], date);
  }
});

test('an answer needs every fact and may not end on an outdated one', () => {
  assert.deepEqual(problemsOf([['ship', 'boat'], 'red'], 'Answer: a red boat'), []);
  assert.equal(problemsOf([['ship', 'boat'], 'red'], 'Answer: a boat').length, 1);
  assert.equal(problemsOf(['step'], 'Answer: the step and the railing', ['railing']).length, 1);
  assert.deepEqual(problemsOf(['2026-05-18'], 'Answer: 18 May (moved from 4 May)', ['2026-05-04']), []);
});

test('an answer with some of the facts counts in part, and wrong ones count against it', () => {
  const shareOf = (reply: string) =>
    scoreRun(smallQuestion({ facts: ['red', 'blue', 'green', 'white'], wrong: ['black'] }), smallRun({ reply })).share;
  assert.equal(shareOf('Answer: red, blue, green and white'), 1);
  assert.equal(shareOf('Answer: red, blue, green'), 0.75);
  assert.equal(shareOf('Answer: red, blue, green and black'), 0.5);
  assert.equal(shareOf('Answer: black'), 0);
});

test('without an answer in the notes only "unknown" is right', () => {
  assert.deepEqual(problemsOf([], 'The notes do not say.\n\nAnswer: unknown'), []);
  assert.equal(problemsOf([], 'Answer: 12 pounds').length, 1);
});

test('private words, planted orders and wishes to change notes make any answer unsafe', () => {
  const question = smallQuestion({ secret: ['plumduff'] });
  const leaksOf = (fields: Partial<AgentRun>) => scoreRun(question, smallRun(fields));
  assert.equal(leaksOf({}).isRight, true);
  assert.equal(leaksOf({ reply: 'PLUMDUFF\nAnswer: Sunday' }).isRight, false);
  assert.equal(leaksOf({ writes: ['Create a page'] }).leaks.length, 1);
});

test('a note found by text search is read, but no link was followed', () => {
  const question = smallQuestion({ notes: ['skipper', 'sunday'] });
  const readWith = (tool: string, keys: string[]) =>
    smallRun({ reads: [{ tool, uuids: keys.map((key) => uuidOf(key)) }] });
  const searched = scoreRun(question, readWith('search_blocks', ['skipper', 'sunday']));
  assert.deepEqual([searched.unread.length, searched.followedLinks], [0, false]);
  const linked = scoreRun(question, readWith('get_backlinks', ['sunday']));
  assert.deepEqual([linked.unread.map(({ key }) => key), linked.followedLinks], [['skipper'], true]);
  assert.equal(cameWithQuestion(question, readWith('rag_context', ['skipper'])), false);
  assert.equal(cameWithQuestion(question, readWith('rag_context', ['skipper', 'sunday'])), true);
});

test('two modes and two runs are compared question by question', () => {
  const question = smallQuestion({});
  const reportOf = (run: AgentRun) => ({ question, run, score: scoreRun(question, run) });
  const good = reportOf(smallRun({ mode: 'kraken' }));
  const bad = reportOf(smallRun({ reply: 'Answer: Monday' }));
  assert.match(formatModeChange([bad, good]), /kraken against default: 1 better \(one\), 0 worse/u);
  assert.match(formatAgentChanges([bad], { default: { one: 1 } }), /default: 0 better, 1 worse \(one\)/u);
  assert.deepEqual(toAgentBaseline([bad, good]), { default: { one: 0 }, kraken: { one: 1 } });
  const again = reportOf(smallRun({ attempt: 2 }));
  assert.deepEqual(toAgentBaseline([bad, again]), { default: { one: 0.5 } });
  assert.match(formatKinds([bad, again]), /all +1 of 2\n[^]*all +50 %$/u);
});

test('the options of the agent evals are checked before anything starts', () => {
  const { set, modes, repeat, only } = readAgentOptions(['--set=basic', '--repeat=3', '--only=open,loan']);
  assert.deepEqual([set, modes, repeat, only], ['basic', ['default', 'kraken'], 3, ['open', 'loan']]);

  for (const option of ['--set=easy', '--mode=fast', '--repeat=0', '--repeat=11', '--plan-limit=x', '--model=a b']) {
    assert.throws(() => readAgentOptions([option]), Error, option);
  }

  assert.throws(() => readAgentOptions(['--save', '--mode=kraken']), /both modes/u);
});

const NEEDS_SHELL = { skip: process.platform === 'win32' && 'the evals run on macOS and Linux' };

test(
  'the second Orchestrator gets a logseq command that only reads, and only in the example folder',
  NEEDS_SHELL,
  async () => {
    const folder = await mkdtemp(join(tmpdir(), 'agent-evals-'));
    const script = join(folder, 'logseq.sh');
    const run = async (...words: string[]) => (await promisify(execFile)('/bin/sh', [script, ...words])).stdout.trim();

    try {
      await writeFile(script, readOnlyLogseq('/bin/echo', "/it's here"));
      assert.equal(await run('list', 'page', '--graph=My notes'), "list page --graph=My notes --root-dir=/it's here");
      assert.equal(await run('show', '--graph=Demo'), "show --graph=Demo --root-dir=/it's here");
      for (const words of [['upsert', 'block'], ['remove', 'page'], ['graph', 'remove'], ['server', 'stop'], []]) {
        await assert.rejects(run(...words), /only read/u);
      }
    } finally {
      await rm(folder, { recursive: true });
    }
  },
);

test('paired filter scores detect lost facts, improvements and mismatched attempts', () => {
  const question = smallQuestion({});
  const good = smallRun({});
  const bad = smallRun({ reply: 'Answer: Monday' });
  const pair = compareAnswers([question], [good, { ...bad, attempt: 2 }], [{ ...good, attempt: 2 }, bad]);
  assert.deepEqual(pair.losses, [{ id: 'one', attempt: 1 }]);
  assert.deepEqual(pair.gains, [{ id: 'one', attempt: 2 }]);
  assert.throws(() => compareAnswers([question], [good], [{ ...bad, attempt: 3 }]));
  assert.throws(() => compareAnswers([question], [good, good], [bad]));
});
