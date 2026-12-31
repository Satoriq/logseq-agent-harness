import assert from 'node:assert/strict';
import test from 'node:test';
import { SECRET_TITLES, SECRET_WORDS } from '../evals/harness/checks/check-constants.ts';
import { leaking, lacking } from '../evals/harness/checks/check-tools.ts';
import { HARNESS_GROUPS } from '../evals/harness/checks/index.ts';
import type { HarnessLab } from '../evals/harness/harness-lab.ts';
import { readHarnessOptions } from '../evals/harness/harness-options.ts';
import { formatHarnessProblems, formatMeasured, toHarnessSheet } from '../evals/harness/harness-report.ts';
import type { CheckResult } from '../evals/harness/harness-runner.ts';
import { firstDifference, readModelRequest, sameStart, wholeText } from '../evals/harness/model-request.ts';
import { scriptedClaude } from '../evals/harness/scripted-claude.ts';
import { readPracticeNotes } from '../evals/practice/practice-notes.ts';
import type { PracticeBlock } from '../evals/practice/practice-notes.ts';
import { formatComparison, formatSheet } from '../evals/sheet-report.ts';

const notes = await readPracticeNotes();
const checks = HARNESS_GROUPS.flatMap(({ checks: of }) => of);

test('every harness check has a name of its own and says what has to be true', () => {
  const ids = checks.map(({ id }) => id);
  assert.equal(new Set(ids).size, ids.length);
  assert.ok(ids.length > 90, `${ids.length} checks`);
  for (const { id, says } of checks) assert.ok(/^[a-z-]+$/u.test(id) && says.length > 10, id);
  // A group can be chosen by its name as well as a check, so no check may have the name of a group.
  for (const { name } of HARNESS_GROUPS) assert.ok(!ids.includes(name), name);
});

const isPrivate = ({ tags }: { tags: readonly string[] }): boolean => tags.includes('private');

/** Every block with whether it is private: itself, or because of its page or a block above it. */
function withPrivacy(blocks: readonly PracticeBlock[], isHidden: boolean): { text: string; isHidden: boolean }[] {
  return blocks.flatMap((block) => {
    const hidden = isHidden || isPrivate(block);
    return [{ text: block.text, isHidden: hidden }, ...withPrivacy(block.children, hidden)];
  });
}

test('the secret words of the harness checks stand only in notes that are private', () => {
  const blocks = notes.pages.flatMap((page) => withPrivacy(page.blocks, isPrivate(page)));

  for (const words of SECRET_WORDS) {
    const holders = blocks.filter(({ text }) => text.toLowerCase().includes(words.toLowerCase()));
    assert.ok(holders.length > 0, `no note says "${words}"`);
    for (const { text, isHidden } of holders) assert.ok(isHidden, text);
  }

  for (const title of SECRET_TITLES) {
    const page = notes.pages.find((candidate) => candidate.title === title);
    assert.ok(page && isPrivate(page), title);
  }
});

const REQUEST = {
  model: 'sonnet',
  system: [{ type: 'text', text: 'Be kind.', cache_control: { type: 'ephemeral' } }],
  tools: [{ name: 'mcp__lsq__get_page', input_schema: {} }],
  messages: [
    { role: 'user', content: 'Read it.' },
    { role: 'assistant', content: [{ type: 'tool_use', id: 'a', name: 'mcp__lsq__get_page', input: { title: 'X' } }] },
    {
      role: 'user',
      content: [{ type: 'tool_result', tool_use_id: 'a', content: [{ type: 'text', text: 'It is X.' }] }],
    },
  ],
};
const requestOf = (changes: object): ReturnType<typeof readModelRequest> =>
  readModelRequest(JSON.stringify({ ...REQUEST, ...changes }));

test('a request to the model is read with its rules, its tools and the last results', () => {
  const request = requestOf({});
  assert.equal(request.system, 'Be kind.');
  assert.deepEqual(request.results, ['It is X.']);
  assert.deepEqual(
    request.tools.map(({ name }) => name),
    ['mcp__lsq__get_page'],
  );
  assert.match(wholeText(request), /Read it\.[\s\S]*It is X\./u);
});

test('what Claude Code adds to an error of the Orchestrator is not taken for its words', () => {
  const text =
    'Error: no such property\nThis tool\'s input schema was not in your prompt when you called it. It is: {"deadline"}';
  const messages = [{ role: 'user', content: [{ type: 'tool_result', tool_use_id: 'a', content: text }] }];
  assert.deepEqual(requestOf({ messages }).results, ['Error: no such property']);
});

test('what the server can reuse is counted from the start, and marks for the cache do not count', () => {
  const [first] = REQUEST.messages;
  const early = requestOf({ messages: [first] });
  assert.equal(sameStart(early, requestOf({})), 1);
  assert.equal(firstDifference(early, requestOf({})), 'nothing');
  // The same text with the mark of the cache somewhere else, and as a list with one text.
  const moved = requestOf({
    system: [{ type: 'text', text: 'Be kind.' }],
    messages: [{ role: 'user', content: [{ type: 'text', text: 'Read it.', cache_control: { type: 'ephemeral' } }] }],
  });
  assert.equal(sameStart(early, moved), 1);

  const otherRules = requestOf({ system: 'Be brief.' });
  assert.ok(sameStart(early, otherRules) < 0.7);
  assert.equal(firstDifference(early, otherRules), 'the system prompt');
  assert.equal(firstDifference(early, requestOf({ tools: [] })), 'the list of tools');
  assert.equal(firstDifference(early, requestOf({ messages: [{ role: 'user', content: 'Other.' }] })), 'message 1');
});

test('Claude Code in a lab has neither the account nor the home folder of the user', () => {
  const script = scriptedClaude("/a b/it's claude", { url: 'http://127.0.0.1:1', home: '/tmp/lab/home' });
  assert.match(script, /ANTHROPIC_BASE_URL='http:\/\/127\.0\.0\.1:1'/u);
  assert.match(script, /HOME='\/tmp\/lab\/home'/u);
  assert.match(script, /unset CLAUDE_CONFIG_DIR ANTHROPIC_AUTH_TOKEN CLAUDE_CODE_OAUTH_TOKEN/u);
  assert.match(script, /exec '\/a b\/it'\\''s claude' "\$@"/u);
});

test('small helpers of the checks say what is missing and what leaks', () => {
  assert.equal(lacking('red and blue', ['red', 'blue']), null);
  assert.match(String(lacking('red', ['red', 'blue'])), /without "blue"/u);
  assert.equal(leaking('red', ['blue']), null);
  assert.match(String(leaking('It is BLUE', ['blue'])), /it has "blue"/u);
});

const resultOf = (id: string, found: string | null, more: Partial<CheckResult> = {}): CheckResult => ({
  group: 'changes',
  check: { id, says: `${id} is true`, run: (lab: HarnessLab) => Promise.resolve(String(lab)) },
  ...{ found, error: null, costs: {}, seconds: 1 },
  ...more,
});

test('the report of the harness checks names what is not true, and leaves out what has no result', () => {
  const results = [
    resultOf('one', null, { costs: { 'chars in all': 1200 } }),
    resultOf('two', 'the text was lost'),
    resultOf('three', null, { error: 'no graph' }),
  ];
  assert.match(formatHarnessProblems(results), /two: two is true\n +but: the text was lost/u);
  assert.match(formatMeasured(results), /one: chars in all 1200/u);

  const before = toHarnessSheet(results, { eval: 'harness' });
  assert.deepEqual(Object.keys(before.items), ['one', 'two']);
  assert.match(formatSheet(before), /changes +2 +50 %/u);
  // Without a model there is no luck, so nothing is said about it.
  assert.doesNotMatch(formatSheet(before), /luck|range/u);

  const after = toHarnessSheet([resultOf('one', null), resultOf('two', null)], { eval: 'harness' });
  const comparison = formatComparison(before, after);
  assert.match(comparison, /no failure here is luck/u);
  assert.match(comparison, /Better: two \(0\/1 → 1\/1\)/u);
});

test('the options of the harness evals have safe values', () => {
  assert.deepEqual(readHarnessOptions([]), { only: undefined, label: 'now', places: 4, save: false });
  assert.deepEqual(readHarnessOptions(['--only=reads,first-request']).only, ['reads', 'first-request']);
  assert.throws(() => readHarnessOptions(['--label=../secrets']), /--label/u);
  assert.throws(() => readHarnessOptions(['--places=0']), /--places/u);
});
