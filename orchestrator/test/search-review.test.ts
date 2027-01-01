import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readLimitsFor } from '../src/chats/turn-runner/read-limits.ts';
import type { PreparedTurn } from '../src/chats/turn-runner/types.ts';
import { readSearchSettings } from '../../core/src/contracts/search-settings.ts';
import type { RunningTurn, TurnRunnerOptions } from '../src/chats/turn-runner/types.ts';
import { resultFilter, searchReviewer } from '../src/chats/turn-runner/search-review.ts';
import { BackgroundQuestions } from '../src/providers/background-questions.ts';
import type { Provider, ConsultRequest } from '../src/providers/provider-types.ts';
import { Policy } from '../src/policy/privacy-policy/index.ts';

function fixture(reply = '{"keep":[2,2]}') {
  const calls: ConsultRequest[] = [];
  const notices: string[] = [];
  const controller = new AbortController();
  const provider = {
    id: 'anthropic',
    locality: 'cloud',
    models: async () => [{ id: 'claude-haiku-5-5', label: 'Haiku 5.5', efforts: ['medium'] }],
    complete: async (request: ConsultRequest) => {
      calls.push(request);
      return reply;
    },
  } as unknown as Provider;
  const questions = new BackgroundQuestions({
    tool: 'filter_search_results',
    policy: new Policy({ deny: [], allow: [] }),
    providers: () => [provider],
    limits: async () => ({}) as never,
  });
  const settings = readSearchSettings({ filterThreshold: 2, filterResults: true });
  const filter = resultFilter(questions, {
    settings,
    signal: controller.signal,
    chatId: 'chat',
    turnId: 'turn',
    local: false,
    notice: (text) => notices.push(text),
    messages: ['Project Green', 'Who approved it?'].map((text, i) => ({
      id: String(i),
      role: i ? 'user' : 'assistant',
      ts: i,
      parts: [{ type: 'text', text }],
    })),
  });
  const input = {
    query: 'approval',
    locality: 'cloud' as const,
    check: () => {},
    sources: ['other', 'Mia approved'].map((text) => ({ text, uuids: [text] })),
  };
  return { filter, settings, input, calls, notices, controller, questions, provider };
}

test('a legacy threshold cannot skip a single visible source', async () => {
  const { filter, input, calls } = fixture('{"keep":[1]}');
  assert.deepEqual(await filter({ ...input, sources: input.sources.slice(0, 1) }), new Set([1]));
  assert.equal(calls.length, 1);
});

test('empty searches, opt-out, reviewed chat, model and effort', async () => {
  const { filter, input, settings, calls } = fixture();
  assert.equal(readSearchSettings({}).filterResults, true);
  assert.equal(await filter({ ...input, sources: [] }), undefined);
  assert.equal(await filter({ ...input, locality: 'local' }), undefined);
  settings.filterResults = false;
  assert.equal(await filter(input), undefined);
  assert.equal(calls.length, 0);
  settings.filterResults = true;
  assert.deepEqual(await filter(input), new Set([2]));
  assert.equal(calls[0]?.model, 'claude-haiku-5-5');
  assert.equal(calls[0]?.effort, 'medium');
  assert.match(calls[0]?.question ?? '', /Project Green.*Who approved it.*approval.*\n.*other.*\n.*Mia/u);
});

test('empty selection, invalid IDs, and cancellation are different outcomes', async () => {
  const empty = fixture('{"keep":[]}');
  assert.deepEqual(await empty.filter(empty.input), new Set());
  const bad = fixture('{"keep":[1,99]}');
  assert.equal(await bad.filter(bad.input), undefined);
  assert.equal(bad.calls.length, 2);
  assert.match(bad.notices[0] ?? '', /original results/u);
  bad.controller.abort();
  await assert.rejects(bad.filter(bad.input), { name: 'AbortError' });
});

test('one invalid batch discards all selections', async () => {
  const { filter, input, calls } = fixture('{"keep":[1]}');
  input.sources = Array.from({ length: 5 }, () => ({ text: 'A'.repeat(11000), uuids: ['a'] }));
  assert.equal(await filter(input), undefined);
  assert.equal(calls.length, 3);
  assert.ok(calls.every((call) => call.question.length <= 24000));
});

test('Filter runs in all chat search modes and accepts a custom prompt', async () => {
  const { questions, provider, controller, calls, input } = fixture();
  const settings = readSearchSettings({ filterResults: true });
  const reviewer = (mode: string, kraken = false) =>
    searchReviewer(
      { searchReviewer: questions, modePrompt: async (key) => 'custom ' + key },
      {
        options: { search: { mode, settings } },
        provider,
        kraken,
        active: { controller },
        events: { append: () => {} },
      } as unknown as RunningTurn,
      [],
    );
  assert.ok(reviewer('kraken', true));
  assert.ok(reviewer('custom'));
  const filter = reviewer('normal');
  assert.ok(filter);
  assert.deepEqual(await filter(input), new Set([2]));
  assert.equal(calls.length, 1);
  assert.match(calls[0]?.systemPrompt ?? '', /custom filter.*keep/su);
});

test('a different cloud provider receives nothing on refusal and asks once in the turn', async () => {
  const { questions, controller, calls, input, settings } = fixture();
  let requests = 0;
  const approvals = {
    request: async () => {
      requests += 1;
      return { view: {}, decision: { decision: 'reject' } };
    },
    resolved: () => {},
  } as unknown as TurnRunnerOptions['approvals'];
  assert.ok(approvals);
  const review = searchReviewer(
    { searchReviewer: questions, approvals },
    {
      provider: { id: 'other', locality: 'cloud' },
      active: { controller },
      options: { search: { settings, mode: 'normal' } },
    } as unknown as RunningTurn,
    [],
  );
  assert.ok(review);
  assert.deepEqual(await Promise.all([review(input), review(input)]), [undefined, undefined]);
  assert.equal(requests, 1);
  assert.equal(calls.length, 0);
});

test('local Gemma can wrap its selection in one JSON fence but cannot insert new IDs', async () => {
  const valid = fixture('```json\n{"keep": [1, 2]}\n```');
  assert.deepEqual(await valid.filter(valid.input), new Set([1, 2]));
  assert.equal(valid.calls.length, 1);
  const invalid = fixture('```json\n{"keep": [0]}\n```');
  assert.equal(await invalid.filter(invalid.input), undefined);
});

for (const id of ['codex', 'claude']) {
  test(id + ' prepares before the first search and keeps each filter request independent', async () => {
    const { provider, questions, controller, input, calls, settings } = fixture();
    const ready = Promise.withResolvers<void>();
    const started = Promise.withResolvers<void>();
    Object.assign(provider, { id });
    settings.filterProvider = id;
    provider.prepareFilter = async (launch) => {
      assert.equal(launch?.model, settings.filterModel);
      started.resolve();
      await ready.promise;
    };
    const review = searchReviewer(
      { searchReviewer: questions },
      {
        provider,
        options: { search: { settings } },
        active: { controller },
        events: { append: () => {} },
      } as unknown as RunningTurn,
      [],
    );
    assert.ok(review);
    await started.promise;
    assert.equal(calls.length, 0);
    const first = review({ ...input, query: 'first query' });
    await new Promise<void>((resolve) => setImmediate(resolve));
    assert.equal(calls.length, 0);
    ready.resolve();
    assert.deepEqual(await first, new Set([2]));
    assert.deepEqual(await review(input), new Set([2]));
    assert.deepEqual(
      calls.map((call) => call.filter),
      [true, true],
    );
    assert.doesNotMatch(calls[1]!.question, /first query/u);
  });
}

test('filter setting overrides legacy fusion preferences for chat and agent searches', () => {
  for (const filterResults of [true, false]) {
    const settings = readSearchSettings({ filterResults, rrf: filterResults, rrfLimit: 45, agentLimits: {} });
    const limits = readLimitsFor({
      provider: { id: 'anthropic' },
      options: { search: { mode: 'kraken', settings } },
    } as PreparedTurn);
    assert.equal(limits.searchLimits?.rrf, !filterResults);
    assert.equal(limits.searchLimits?.rrfLimit, 45);
    assert.equal(limits.agentSearchLimits?.rrfLimit, 45);
    assert.equal(limits.agentSearchLimits?.rrf, !filterResults);
  }
});
