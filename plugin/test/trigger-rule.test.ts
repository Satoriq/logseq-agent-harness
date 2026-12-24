import assert from 'node:assert/strict';
import { test } from 'node:test';
import { TRIGGER_TEXT } from '../../core/src/jobs/trigger-constants.ts';
import { TRIGGER_SYSTEM_PROMPT, triggerFromWords, triggerQuestion } from '../../core/src/jobs/trigger-prompt.ts';
import { describeTrigger, matchesTrigger, parseTriggerRule } from '../../core/src/jobs/trigger-rule.ts';
import type { TriggerNote } from '../../core/src/jobs/trigger-rule.ts';

const TODAY = 20261224;
const note = (patch: Partial<TriggerNote> = {}): TriggerNote => ({
  ...{ title: 'Pay the invoice', tags: ['Task', 'Client'], status: 'Done', page: 'Baxter contract' },
  ...{ journalDay: null, assignees: ['AI'] },
  ...patch,
});

test('a rule is read strictly', () => {
  assert.deepEqual(parseTriggerRule({ on: 'tag', tag: ' #Review ' }), { on: 'tag', tag: 'Review' });
  assert.deepEqual(parseTriggerRule({ on: 'journal' }), { on: 'journal' });

  for (const value of [
    null,
    'tag',
    { on: 'toString' },
    { on: 'tag' },
    { on: 'tag', tag: '#' },
    { on: 'tag', tag: 'a\nb' },
    { on: 'tag', tag: 'x'.repeat(201) },
    { on: 'tag', tag: 'a', run: 'rm' },
    { on: 'status', status: 'Done', tag: 4 },
    { on: 'note', all: [] },
    { on: 'note', all: [{ field: 'text', value: 'a', not: true }] },
    {
      on: 'note',
      all: [
        { field: 'text', value: 'a' },
        { field: 'secret', value: 'b' },
      ],
    },
    { on: 'note', all: Array.from({ length: 7 }, () => ({ field: 'text', value: 'a' })) },
  ]) {
    assert.equal(parseTriggerRule(value), null, JSON.stringify(value));
  }
});

test('rules match notes as they are now, without regard to case', () => {
  assert.ok(matchesTrigger({ on: 'tag', tag: 'client' }, note(), TODAY));
  assert.ok(matchesTrigger({ on: 'status', status: 'done', tag: 'client' }, note(), TODAY));
  assert.ok(!matchesTrigger({ on: 'status', status: 'done', tag: 'home' }, note(), TODAY));
  assert.ok(matchesTrigger({ on: 'assigned', to: 'ai' }, note(), TODAY));
  assert.ok(!matchesTrigger({ on: 'page', page: 'Baxter' }, note(), TODAY));
  assert.ok(matchesTrigger({ on: 'journal' }, note({ journalDay: TODAY }), TODAY));
  assert.ok(!matchesTrigger({ on: 'journal' }, note({ journalDay: TODAY - 1 }), TODAY));
});

const CODE = 'note.status === "Done" && has(note.tags, "Client")';
const RULE = { on: 'code', per: 'note', about: 'When it is done.', code: CODE } as const;

test('a condition is part of a rule only when its code works', () => {
  assert.deepEqual(parseTriggerRule(RULE), RULE);
  assert.equal(describeTrigger(RULE), 'When it is done.');
  assert.equal(describeTrigger({ ...RULE, about: '' }), 'When your condition holds for a note.');
  for (const code of ['', 'process.exit()', 'note.text.constructor', '(() => fetch("x"))()', 'note.tag', 'note =>']) {
    assert.equal(parseTriggerRule({ ...RULE, code }), null, code);
  }
  assert.equal(parseTriggerRule({ ...RULE, per: 'graph' }), null);
  assert.equal(parseTriggerRule({ ...RULE, about: 'a\nb' }), null);
});

test("a model's answer is only ever a condition that works, or a reason", async () => {
  const { on: _on, ...answer } = RULE;
  const asked: string[] = [];
  const ask = (...answers: string[]) => {
    asked.length = 0;
    return triggerFromWords({ sentence: 'when it is done' }, (_system, question) => {
      asked.push(question);
      return Promise.resolve(answers.shift() ?? '');
    });
  };
  assert.deepEqual(
    await ask(`\`\`\`json
${JSON.stringify(answer)}
\`\`\``),
    { rule: RULE },
  );
  assert.deepEqual(await ask('{"error":"Not a note."}'), { reason: 'Not a note.' });
  assert.equal(asked.length, 1);

  assert.deepEqual(await ask(JSON.stringify({ ...answer, code: 'note.tag' }), JSON.stringify(answer)), { rule: RULE });
  assert.match(asked[1] ?? '', /there is no field “tag” there/u, 'the model gets told what was wrong');
  assert.deepEqual(await ask('() => process.exit()', 'no'), { reason: TRIGGER_TEXT.notUnderstood });
});

test('words change a condition that is there', () => {
  assert.match(
    triggerQuestion({ sentence: 'not on weekends', current: RULE }),
    /The condition now:[^]*Client[^]*not on weekends/u,
  );
  assert.doesNotMatch(triggerQuestion({ sentence: 'x' }), /The condition now/u);
});

test('the examples a model gets are conditions that work', () => {
  const answers = [...TRIGGER_SYSTEM_PROMPT.matchAll(/→ (\{.*\})$/gmu)].map(
    ([, json = '']) => JSON.parse(json) as object,
  );
  assert.equal(answers.length, 4);
  for (const example of answers) {
    assert.ok('error' in example || parseTriggerRule({ ...example, on: 'code' }), JSON.stringify(example));
  }
});
