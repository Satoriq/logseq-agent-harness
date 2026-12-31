import assert from 'node:assert/strict';
import { test } from 'node:test';
import { fullChatHeading, messageBlockText } from '../src/memory/chat-memory/full-chat-text.ts';

const CHOICE = { provider: 'codex', model: 'gpt-5' };
/** Local times: just after midnight is still the day before in UTC, east of Greenwich. */
const FIRST_DAY = new Date(2026, 11, 25, 0, 30).getTime();
const LATER_DAY = new Date(2026, 11, 28, 23, 30).getTime();

const question = (at: number) => ({ role: 'user', text: 'Why is it bitter?', at, provider: 'claude' });
const answer = (at: number) => ({ role: 'assistant', text: 'Too hot.', at });

test('the heading of a saved chat names each local day and each model once', () => {
  const messages = [
    question(FIRST_DAY),
    { ...answer(FIRST_DAY), provider: 'claude', model: 'opus' },
    question(LATER_DAY),
    answer(LATER_DAY),
  ];
  assert.equal(fullChatHeading(messages, CHOICE), 'Full chat (2026-12-25, 2026-12-28, opus, gpt-5)');
});

test('an answer is labelled with the provider that wrote it, not with the one used last', () => {
  assert.equal(messageBlockText({ ...answer(FIRST_DAY), provider: 'claude' }, CHOICE), 'claude: Too hot.');
  assert.equal(messageBlockText(answer(FIRST_DAY), CHOICE), 'codex: Too hot.', 'an old answer without a provider');
  assert.equal(messageBlockText(question(FIRST_DAY), CHOICE), 'You: Why is it bitter?');
});
