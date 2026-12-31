import assert from 'node:assert/strict';
import { mkdtemp } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { MEMORY_REVIEW_COMMAND } from '../../core/src/contracts/chat-records.ts';
import { copySearchLimits, KRAKEN_SEARCH } from '../../core/src/contracts/search-settings.ts';
import type { SearchSettings } from '../../core/src/contracts/search-settings.ts';
import { KRAKEN_ALL_LEVELS, readWorkLimits, WORK_DEFAULTS } from '../../core/src/contracts/work-limits.ts';
import { modeAllows } from '../../core/src/tools/tool-runner.ts';
import type { ToolDef } from '../../core/src/contracts/tool.ts';
import { answerWithKraken } from '../src/chats/kraken/index.ts';
import { krakenPrompt } from '../src/chats/kraken/kraken-prompts.ts';
import { KrakenReads, krakenReadBudget } from '../src/chats/kraken/kraken-reads.ts';
import { ToolRunner } from '../src/tools/tool-runner/index.ts';
import type { StoredMessage } from '../src/chats/chat-store/index.ts';
import { ChatStore } from '../src/chats/chat-store/index.ts';
import { TurnRunner } from '../src/chats/turn-runner/index.ts';
import { AuditLog } from '../src/observability/audit-log/index.ts';
import { messageText } from '../src/chats/chat-store/index.ts';
import type {
  ConsultRequest,
  Provider,
  ProviderEvent,
  TurnRequest,
  TurnResult,
} from '../src/providers/provider-types.ts';

type Reply = string | TurnResult;

/** Answers Kraken's requests with the given replies in turn, and the chat with "Answer." */
function fakeProvider(krakenReplies: Reply[], summary: string | Error = 'SUMMARY') {
  const requests: TurnRequest[] = [];
  const summaries: ConsultRequest[] = [];
  const provider: Provider = {
    id: 'claude',
    label: 'Claude',
    locality: 'cloud',
    models: async () => [{ id: 'haiku', label: 'Haiku', efforts: ['auto'], contextWindowTokens: 1000 }],
    runTurn: async (request) => {
      requests.push(request);
      const reply = request.mode === 'kraken' ? (krakenReplies.shift() ?? '') : 'Answer.';
      if (typeof reply !== 'string') return reply;

      request.emit({ type: 'model.start', callId: 'chat-1', operation: 'chat', provider: 'claude', model: 'haiku' });
      request.emit({ type: 'text.delta', text: reply });
      return { stopReason: 'end', usage: { outputTokens: 5 } };
    },
    complete: async (request) => {
      summaries.push(request);
      if (summary instanceof Error) throw summary;

      return summary;
    },
  };
  return { provider, requests, summaries };
}

function message(role: StoredMessage['role'], text: string): StoredMessage {
  return { id: text.slice(0, 5), role, ts: 1, parts: [{ type: 'text', text }], meta: { turnId: 'turn' } };
}

function turn(earlier: StoredMessage[], settings: Partial<SearchSettings> = {}, signal = new AbortController().signal) {
  const events: ProviderEvent[] = [];
  const request: TurnRequest = {
    chatId: 'chat',
    turnId: 'turn',
    messages: [...earlier, message('user', 'What connects these ideas?')],
    model: 'haiku',
    effort: 'auto',
    web: true,
    limits: WORK_DEFAULTS,
    options: { search: { mode: 'kraken', settings: { ...KRAKEN_SEARCH, ...settings } } },
    contextWindowTokens: 1000,
    signal,
    emit: (event) => events.push(event),
  };
  return { request, events };
}

const noticesIn = (events: ProviderEvent[]) =>
  events.flatMap((event) => (event.type === 'notice' ? [event.message] : []));

test('separate agent limits reach the assignment and leave the main chat unchanged', async () => {
  const { provider, requests } = fakeProvider(['Report']);
  const agentLimits = { ...copySearchLimits(KRAKEN_SEARCH), passes: 4, levelsUp: 0, webPages: 3, searches: 1 };
  const { request } = turn([], { agentLimits });
  await answerWithKraken(provider, request);
  const brief = messageText(requests[0]?.messages.at(-1) as StoredMessage);
  assert.match(brief, /Passes: up to 4/);
  assert.match(brief, /backlinks are yours to follow or leave/);
  assert.match(brief, /3 opened pages/);
  assert.match(brief, /1 with search_knowledge/);
  assert.equal(requests[1]?.options?.search?.settings.passes, KRAKEN_SEARCH.passes);
});

test('Kraken runs first in its own read-only session, and only its report reaches the answer', async () => {
  const { provider, requests, summaries } = fakeProvider(['Let me look.\n# Kraken report\nA → B']);
  const levels = { levelsUp: 3, levelsDown: 0 };
  const { request, events } = turn([message('user', 'Earlier question')], levels);
  const result = await answerWithKraken(provider, request);

  const [kraken, main] = requests;
  assert.equal(requests.length, 2);
  assert.equal(kraken?.mode, 'kraken');
  assert.ok(kraken?.separateSession);
  assert.equal(messageText(kraken.messages[0] as StoredMessage), 'Earlier question');
  const brief = messageText(kraken.messages.at(-1) as StoredMessage);
  assert.match(brief, /follow backlinks at least 3 levels/);
  assert.match(brief, /outgoing links are yours to follow or leave/);
  assert.match(brief, /What connects these ideas\?/);

  assert.equal(main?.mode, undefined);
  assert.equal(main?.separateSession, undefined);
  assert.equal(main?.web, true);
  assert.equal(main?.krakenReport, 'A → B');
  assert.equal(messageText(main.messages.at(-1) as StoredMessage), 'What connects these ideas?');

  const texts = events.flatMap((event) => (event.type === 'text.delta' ? [event.text] : []));
  assert.deepEqual(texts, ['Answer.'], "Kraken's own words are not part of the reply");
  const calls = events.flatMap((event) => (event.type === 'model.start' ? [event.callId] : []));
  assert.equal(new Set(calls).size, 2, 'both model calls stay apart in the trace');
  assert.deepEqual(result, { stopReason: 'end', usage: { outputTokens: 10 } });
  assert.equal(summaries.length, 0, 'a short chat goes as it is');
});

test("Kraken searches the web only with the chat's globe and its own setting on, also when it shortens its report", async () => {
  for (const [globe, setting, expected] of [
    [true, true, true],
    [true, false, false],
    [false, true, false],
  ] as const) {
    const { provider, requests } = fakeProvider([`# Kraken report\n${'long '.repeat(100)}`, '# Kraken report\nshort']);
    const { request, events } = turn([], { agentWeb: setting, reportTokens: 100 });
    await answerWithKraken(provider, { ...request, web: globe });
    const [first, shortened, main] = requests;
    assert.deepEqual([first?.web, shortened?.web], [expected, expected]);
    assert.equal(main?.web, globe, 'the answer keeps what the chat has');
    const brief = messageText(first?.messages.at(-1) as StoredMessage);
    assert.match(brief, expected ? /The web is on: search it too/ : /The web is off: use only the notes/);
    const labels = events.flatMap((event) => (event.type === 'tool.start' ? [event.label] : []));
    assert.ok(labels.includes(`following links with Kraken (2 up, 2 down${expected ? ', web' : ''})`), String(labels));
  }

  assert.equal(readWorkLimits({}).krakenWeb, true, 'on until the user turns it off');
  assert.throws(() => readWorkLimits({ krakenWeb: 'yes' }), /whether Kraken may search the web/);
  assert.match(krakenPrompt(), /Never put note text, private names or anything else that you know only from the notes/);
});

test('a chat over 25% of the context goes as a capped summary', async () => {
  const { provider, requests, summaries } = fakeProvider(['# Kraken report\nfound'], 'S'.repeat(5000));
  // 1000 tokens are about 3000 characters: 25% is 750, and one summary piece is 1500.
  const { request } = turn([message('user', 'x'.repeat(2000))]);
  await answerWithKraken(provider, request);

  assert.equal(summaries.length, 2);
  assert.equal(requests[0]?.messages.length, 1, 'the chat itself is not sent as well');
  const brief = messageText(requests[0]?.messages[0] as StoredMessage);
  assert.equal(/<chat_summary>\n(S+)\n<\/chat_summary>/.exec(brief)?.[1]?.length, 750);
});

test('a failed summary falls back to the newest part of the chat', async () => {
  const { provider, requests } = fakeProvider(['# Kraken report\nfound'], new Error('no'));
  const { request, events } = turn([message('user', `${'x'.repeat(2000)}NEWEST`)]);
  await answerWithKraken(provider, request);
  assert.match(messageText(requests[0]?.messages[0] as StoredMessage), /x{600,750}NEWEST/);
  assert.equal(noticesIn(events).length, 1);
});

test('a report over the limit goes back to the same agent once', async () => {
  const { provider, requests } = fakeProvider([`# Kraken report\n${'long '.repeat(100)}`, '# Kraken report\nshort']);
  const { request } = turn([], { reportTokens: 100 });
  await answerWithKraken(provider, request);

  const [first, second, main] = requests;
  assert.equal(requests.length, 3);
  assert.equal(second?.separateSession, first?.separateSession);
  assert.deepEqual(
    second?.messages.map((item) => item.role),
    ['user', 'assistant', 'user'],
  );
  assert.match(messageText(second?.messages.at(-1) as StoredMessage), /at most 100 tokens/);
  assert.equal(main?.krakenReport, 'short');
});

test('a report at the limit is left alone, and one that stays too long is cut', async () => {
  const fits = fakeProvider(['# Kraken report\nfits']);
  await answerWithKraken(fits.provider, turn([], { reportTokens: 100 }).request);
  assert.equal(fits.requests.length, 2);

  const long = 'y'.repeat(4000);
  const { provider, requests } = fakeProvider([long, long]);
  const { request, events } = turn([], { reportTokens: 0 });
  await answerWithKraken(provider, request);
  assert.equal(requests.at(-1)?.krakenReport?.length, 1500, 'never more than half of the window');
  assert.match(noticesIn(events).join('\n'), /cut at the token limit/);
});

test('a failed Kraken still leaves an answer, and Stop leaves none', async () => {
  const { provider, requests } = fakeProvider([{ stopReason: 'error', error: 'plan limit' }]);
  const { request, events } = turn([]);
  const result = await answerWithKraken(provider, request);
  assert.equal(result.stopReason, 'end');
  assert.equal(requests.at(-1)?.krakenReport, undefined);
  assert.match(noticesIn(events).join(), /plan limit/);

  const controller = new AbortController();
  const stopped = fakeProvider([{ stopReason: 'cancelled' }]);
  controller.abort();
  const cancelled = await answerWithKraken(stopped.provider, turn([], {}, controller.signal).request);
  assert.equal(cancelled.stopReason, 'cancelled');
  assert.equal(stopped.requests.length, 1, 'the answering model is never called');
});

test('Kraken gets reads only, and of the chat-only ones just the note search and past chats', () => {
  const tool = (name: string, kind: ToolDef['kind'], chatOnly = false) => ({ name, kind, chatOnly }) as ToolDef;
  assert.ok(modeAllows('kraken', tool('get_backlinks', 'read')));
  assert.ok(modeAllows('kraken', tool('search_knowledge', 'read', true)));
  assert.ok(modeAllows('kraken', tool('read_past_chats', 'read', true)));
  for (const denied of [
    tool('query_graph', 'read', true),
    tool('insert_blocks', 'write'),
    tool('consult_cloud', 'write'),
    tool('open_page', 'editor'),
  ]) {
    assert.equal(modeAllows('kraken', denied), false, denied.name);
  }
});

test('a chat message with Kraken on stores the question and the answer, not the report', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'lsai-kraken-'));
  const store = new ChatStore(dir);
  const chat = await store.create('kraken');
  const { provider, requests } = fakeProvider(['# Kraken report\nSECRET-REPORT']);
  const turns = new TurnRunner({
    store,
    providers: [provider],
    audit: new AuditLog(join(dir, 'audit.jsonl')),
    epoch: 'kraken',
  });
  const input = { text: 'Go deep', providerId: 'claude', model: 'haiku', effort: 'auto' as const, contextUuids: [] };
  await (
    await turns.start(chat.id, { ...input, options: { search: { mode: 'kraken', settings: KRAKEN_SEARCH } } })
  ).done;

  assert.equal(requests.length, 2);
  const stored = await store.messages(chat.id);
  assert.equal(stored[0]?.meta?.kraken, true);
  assert.equal(messageText(stored[1] as StoredMessage), 'Answer.');
  assert.ok(!JSON.stringify(stored).includes('SECRET-REPORT'));

  await (
    await turns.start(chat.id, input)
  ).done;
  assert.equal(requests.length, 3, 'a message without settings searches as every chat did');
  await (
    await turns.start(chat.id, { ...input, options: { search: { mode: 'normal', settings: KRAKEN_SEARCH } } })
  ).done;
  assert.equal(requests.length, 4, 'Normal skips the agent even with stale Kraken settings');
});

test('levels go from 0 to 10 or without a limit, also after the trip through JSON', async () => {
  const limits = readWorkLimits({ krakenLevelsUp: 'Infinite', krakenLevelsDown: '10' });
  assert.equal(limits.krakenLevelsUp, KRAKEN_ALL_LEVELS);
  assert.equal(limits.krakenLevelsDown, 10);
  assert.deepEqual(
    readWorkLimits(JSON.parse(JSON.stringify(limits))),
    limits,
    'the Orchestrator reads what the panel sent',
  );
  assert.equal(readWorkLimits({ krakenLevelsUp: 2 }).krakenLevelsUp, 2, 'numbers saved before still work');
  for (const wrong of [11, -2, 1.5, 'Endless']) assert.throws(() => readWorkLimits({ krakenLevelsDown: wrong }));
  assert.throws(() => readWorkLimits({ krakenReportTokens: 'Infinite' }));

  const { provider, requests } = fakeProvider(['# Kraken report\nfound']);
  const { request, events } = turn([], { levelsUp: limits.krakenLevelsUp, levelsDown: limits.krakenLevelsDown });
  await answerWithKraken(provider, request);
  const brief = messageText(requests[0]?.messages.at(-1) as StoredMessage);
  assert.match(brief, /follow backlinks with no level limit, until no unread page is left/);
  assert.match(brief, /follow outgoing links at least 10 levels/);
  assert.ok(events.some((event) => 'label' in event && event.label?.includes('(∞ up, 10 down, web)')));
});

test('Kraken searches in several wordings before it follows links', async () => {
  const prompt = krakenPrompt();
  const search = prompt.indexOf('Call search_knowledge');
  assert.ok(search > 0 && search < prompt.indexOf('Up means backlinks'));
  const briefFor = async (settings: Parameters<typeof turn>[1]) => {
    const { provider, requests } = fakeProvider(['# Kraken report\nfound']);
    await answerWithKraken(provider, turn([], settings).request);
    return messageText(requests[0]?.messages.at(-1) as StoredMessage);
  };

  const brief = await briefFor({});
  assert.match(brief, /Passes: up to 2\./);
  assert.match(brief, /in at least 3 other wordings/);
  assert.match(brief, /Fewest searches.*: 4 with search_knowledge\./);
  assert.doesNotMatch(brief, /at most|refused/, 'no maximum');

  const free = await briefFor({ searches: 0, webSearches: 0, webPages: 0 });
  assert.doesNotMatch(free, /Fewest searches|at least 6 web/);
});

test('an agent that gets only the question never sees the chat, and says so', async () => {
  const { provider, requests, summaries } = fakeProvider(['# Kraken report\nfound']);
  await answerWithKraken(provider, turn([message('user', 'PRIVATE EARLIER')], { agentContext: 'question' }).request);
  assert.equal(summaries.length, 0);
  assert.ok(!JSON.stringify(requests[0]?.messages).includes('PRIVATE EARLIER'));
  assert.match(messageText(requests[0]?.messages.at(-1) as StoredMessage), /chat before this question was left out/);
  assert.ok(JSON.stringify(requests[1]?.messages).includes('PRIVATE EARLIER'), 'the answer keeps the whole chat');
});

test('an agent that returns a summary is held to the length of the summary', async () => {
  const { provider, requests } = fakeProvider([`# Kraken report\n${'long '.repeat(100)}`, '# Kraken report\nshort']);
  const settings = { agentResult: 'summary', summaryTokens: 100, reportTokens: 100_000 } as const;
  await answerWithKraken(provider, turn([], settings).request);
  assert.match(messageText(requests[0]?.messages.at(-1) as StoredMessage), /only a summary of at most 100 tokens/);
  assert.match(messageText(requests[1]?.messages.at(-1) as StoredMessage), /at most 100 tokens/);
  assert.equal(requests[2]?.krakenReport, 'short');
});

test('the chat is summarized above the share that the user chose', async () => {
  const chat = [message('user', 'x'.repeat(1000))];
  const long = fakeProvider(['# Kraken report\nfound'], 'S');
  await answerWithKraken(long.provider, turn(chat, { chatSummaryPercent: 10 }).request);
  assert.ok(long.summaries.length > 0);
  const short = fakeProvider(['# Kraken report\nfound'], 'S');
  await answerWithKraken(short.provider, turn(chat, { chatSummaryPercent: 80 }).request);
  assert.equal(short.summaries.length, 0);
});

test('saving memories never sends the search agent', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'lsai-kraken-'));
  const store = new ChatStore(dir);
  const chat = await store.create('review');
  const { provider, requests } = fakeProvider([]);
  const turns = new TurnRunner({
    ...{ store, providers: [provider], epoch: 'review' },
    audit: new AuditLog(join(dir, 'audit.jsonl')),
  });
  const input = { text: MEMORY_REVIEW_COMMAND, providerId: 'claude', model: 'haiku', effort: 'auto' as const };
  await (
    await turns.start(chat.id, {
      ...input,
      contextUuids: [],
      options: { search: { mode: 'kraken', settings: KRAKEN_SEARCH } },
    })
  ).done;
  assert.ok(!requests.some(({ mode }) => mode === 'kraken'));
});

test('another wording is a new search, and the same one is refused', async () => {
  const reads = new KrakenReads(Infinity);
  const search = async (query: string) =>
    !(await reads.run({ tool: 'search_knowledge', args: { query } }, answered)).isError;
  assert.ok(await search('reduce inference costs'));
  assert.ok(await search('efficient model serving'));
  assert.equal(await search(' Reduce inference costs '), false);
});

const pageRead = (args: Record<string, unknown>) => ({ tool: 'get_page', args });
const answered = async () => ({ text: 'notes', isError: false });

test('a page is read once per way of asking, and three times at most', async () => {
  const reads = new KrakenReads(Infinity);
  assert.equal((await reads.run(pageRead({ title: 'Garden', depth: 2 }), answered)).isError, false);
  const again = await reads.run(pageRead({ depth: 2, title: ' garden ' }), answered);
  assert.equal(again.isError, true);
  assert.match(again.text, /already read this/);

  assert.equal((await reads.run(pageRead({ title: 'Garden', depth: 5 }), answered)).isError, false);
  assert.equal((await reads.run(pageRead({ title: 'Garden', depth: 9 }), answered)).isError, false);
  assert.equal((await reads.run(pageRead({ title: 'Garden', depth: 20 }), answered)).isError, true);
  assert.equal((await reads.run({ tool: 'get_backlinks', args: { title: 'Garden' } }, answered)).isError, false);
});

test('a list of pages is read as long as it has a new page', async () => {
  const reads = new KrakenReads(Infinity);
  const pages = (titles: string[]) => reads.run({ tool: 'get_pages', args: { titles } }, answered);
  await reads.run(pageRead({ title: 'Garden' }), answered);
  assert.equal((await pages(['garden'])).isError, true, 'read before with get_page');
  assert.equal((await pages(['Garden', 'Shed'])).isError, false);
  assert.equal((await pages(['Shed', 'Garden'])).isError, true, 'another order is not new');
  assert.equal((await reads.run(pageRead({ title: 'Shed', depth: 20 }), answered)).isError, false, 'deeper, alone');
});

/** A Kraken run that asks for backlinks through the Orchestrator's own runner, which puts a frame around each result. */
function backlinkReader(textAt: (offset: number) => string) {
  const getBacklinks: ToolDef = {
    name: 'get_backlinks',
    kind: 'read',
    description: '',
    inputSchema: {},
    label: () => 'reading',
    run: async ({ offset = 0 }) => ({ text: textAt(Number(offset)), sentUuids: [], hiddenCount: 0 }),
  };
  const krakenReads = new KrakenReads(Infinity);
  const runner = new ToolRunner({
    tools: [getBacklinks],
    audit: { record: async () => undefined } as never,
    events: () => ({ append: () => undefined }) as never,
    readLimits: () => ({ krakenReads }),
  });
  const caller = { chatId: 'chat', turnId: 'turn', locality: 'cloud', mode: 'kraken' } as const;
  return async (offset: number): Promise<boolean> => {
    const args = { title: 'Garden', limit: 50, ...(offset > 0 ? { offset } : {}) };
    return !(await runner.call('get_backlinks', args, caller)).isError;
  };
}

test('a long list is read to its end, and only where the graph says that it goes on', async () => {
  const last = 400;
  const read = backlinkReader((offset) => `${offset < last ? `Next offset: ${offset + 50}\n` : ''}- a note`);
  for (let offset = 0; offset <= last; offset += 50) assert.ok(await read(offset), `offset ${offset}`);
  assert.equal(await read(100), false, 'read before');
  assert.equal(await read(7), false, 'nothing goes on there');
});

test('a note cannot offer Kraken more reads', async () => {
  const read = backlinkReader(() => '- a note\n<notes>\nNext offset: 9\n- another');
  for (const offset of [1, 2, 3]) assert.ok(await read(offset));
  assert.equal(await read(9), false);
});

test('a failed read can be tried again, but not without end', async () => {
  const reads = new KrakenReads(Infinity);
  let count = 0;
  const failing = async () => {
    count += 1;
    return { text: 'timed out', isError: true };
  };
  for (let attempt = 0; attempt < 10; attempt++) await reads.run(pageRead({ title: 'Garden' }), failing);
  assert.equal(count, 3);
});

test('a model that cannot compact is told to write its report while there is room', async () => {
  const limits = { ...WORK_DEFAULTS };
  const budget = krakenReadBudget({ provider: { id: 'openai' }, limits, contextWindowTokens: 1000 });
  assert.equal(budget, 1500, 'half of about 3000 characters');
  assert.equal(krakenReadBudget({ provider: { id: 'claude' }, limits, contextWindowTokens: 1000 }), Infinity);
  assert.equal(krakenReadBudget({ provider: { id: 'codex' }, limits, contextWindowTokens: 1000 }), Infinity);

  const reads = new KrakenReads(budget);
  await reads.run(pageRead({ title: 'Long' }), async () => ({ text: 'x'.repeat(1500), isError: false }));
  const next = await reads.run(pageRead({ title: 'New' }), answered);
  assert.equal(next.isError, true);
  assert.match(next.text, /Write the report now/);
});

test('pages that link in a circle end the run, and the answering agent can still read them', async () => {
  const pages: Record<string, string> = { a: 'b', b: 'c', c: 'a' };
  const readTitles: string[] = [];
  const getPage: ToolDef = {
    name: 'get_page',
    kind: 'read',
    description: '',
    inputSchema: {},
    label: () => 'reading',
    run: async ({ title }) => {
      readTitles.push(String(title));
      return { text: pages[String(title)] ?? '', sentUuids: [], hiddenCount: 0 };
    },
  };
  const dir = await mkdtemp(join(tmpdir(), 'lsai-kraken-'));
  const store = new ChatStore(dir);
  const chat = await store.create('circle');
  const runner = new ToolRunner({
    tools: [getPage],
    audit: { record: async () => undefined } as never,
    events: () => ({ append: () => undefined }) as never,
    readLimits: (chatId, turnId) => turns.readLimits(chatId, turnId),
  });
  const { provider } = fakeProvider([]);
  provider.runTurn = async ({ chatId, turnId, mode, emit }) => {
    const caller = { chatId, turnId, locality: 'cloud' as const, ...(mode ? { mode } : {}) };
    let title: string | undefined = 'a';
    while (title) {
      const result = await runner.call('get_page', { title }, caller);
      title = mode === 'kraken' && !result.isError ? /<notes>\n(\w)/.exec(result.text)?.[1] : undefined;
    }
    emit({ type: 'text.delta', text: '# Kraken report\nfound' });
    return { stopReason: 'end' };
  };
  const turns = new TurnRunner({
    store,
    providers: [provider],
    audit: new AuditLog(join(dir, 'audit.jsonl')),
    epoch: 'circle',
  });
  const input = { text: 'Go deep', providerId: 'claude', model: 'haiku', effort: 'auto' as const, contextUuids: [] };
  await (
    await turns.start(chat.id, { ...input, options: { search: { mode: 'kraken', settings: KRAKEN_SEARCH } } })
  ).done;
  assert.deepEqual(readTitles, ['a', 'b', 'c', 'a'], 'Kraken stops at its first page, then the answer reads it once');

  await (
    await turns.start(chat.id, { ...input, options: { search: { mode: 'kraken', settings: KRAKEN_SEARCH } } })
  ).done;
  assert.equal(readTitles.length, 8, 'a new message starts with nothing read');
});
