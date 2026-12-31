import assert from 'node:assert/strict';
import { test } from 'node:test';
import { MEMORY_REVIEW_COMMAND } from '../src/contracts/chat-records.ts';
import {
  EARLIER_QUESTIONS,
  earlierQuestions,
  followUpSearchText,
  looksLikeFollowUp,
} from '../src/rag/follow-up-search.ts';
import { ALL_NOTES, scopedQuestion } from '../src/tools/search-scope.ts';

const REFUND = 'What did we decide about the refund for the broken lamp?';

test('a follow-up is searched with the question it belongs to and everything asked since', () => {
  const earlier = ['When does the gym contract end this year?', REFUND, 'And who told the customer?'];
  assert.equal(
    followUpSearchText('When was that?', earlier),
    `${REFUND}\nAnd who told the customer?\nWhen was that?`,
    'the search goes back past the second follow-up, and not to the question before the real one',
  );
});

test('a question that stands on its own, the first message and thanks add nothing', () => {
  assert.equal(followUpSearchText('Which colour did we choose for the bedroom walls?', [REFUND]), null);
  assert.equal(followUpSearchText('And who told the customer?', []), null);
  for (const thanks of ['Thanks!', 'ok', 'Дякую', '谢谢']) assert.equal(followUpSearchText(thanks, [REFUND]), null);
});

test('follow-ups are recognised in English, Ukrainian and Chinese', () => {
  for (const text of [
    'And the oven?',
    "What's its serial number in the end?",
    'А хто сказав про це клієнту?',
    '它多少钱？',
    '为什么？',
  ]) {
    assert.equal(looksLikeFollowUp(text), true, text);
  }

  for (const text of [
    'Which oven did we buy for the kitchen?',
    'Коли закінчується договір зі спортзалом у 2027 році?',
    'Таня купила квитки на концерт у Львові',
    '厨房的烤箱保修到什么时候结束',
  ]) {
    assert.equal(looksLikeFollowUp(text), false, text);
  }
});

test('earlier questions are cut to a few short ones, without commands, thanks and search settings', () => {
  const scoped = scopedQuestion(REFUND, { ...ALL_NOTES, source: 'journals' });
  assert.deepEqual(earlierQuestions([scoped, 'thanks', MEMORY_REVIEW_COMMAND, ' ', 'And  who\ntold them?']), [
    REFUND,
    'And who told them?',
  ]);
  const many = earlierQuestions(Array.from({ length: 20 }, (_, index) => `${index} ${'x'.repeat(2_000)}`));
  assert.equal(many.length, EARLIER_QUESTIONS.count);
  assert.ok(many.every((question) => question.length === EARLIER_QUESTIONS.characters));
  assert.ok(many.at(-1)?.startsWith('19 '), 'the newest ones stay');
});
