import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import type { TestContext } from 'node:test';
import type { ApprovalDecision, ApprovalRequest } from '../../core/src/contracts/approval.ts';
import type { ToolApprovalPort } from '../../core/src/tools/tool-runner.ts';
import { ChatStore } from '../src/chats/chat-store/index.ts';
import { permissionActions, permissionReviewer } from '../src/providers/claude-cli-provider/permission-tool.ts';
import { siteOf, WebPageReview } from '../src/providers/claude-cli-provider/web-page-review.ts';

const APPROVE: ApprovalDecision = { decision: 'apply', reason: 'user' };
const DECLINE: ApprovalDecision = { decision: 'reject', reason: 'user' };

async function setup(t: TestContext, decision: ApprovalDecision = DECLINE) {
  const directory = await mkdtemp(join(tmpdir(), 'lsai-pages-'));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const store = new ChatStore(directory);
  const cards: ApprovalRequest[] = [];
  const state = { decision };
  const approvals = {
    request: async (_chatId: string, _turnId: string, view: ApprovalRequest) => {
      cards.push(view);
      return { view, decision: state.decision };
    },
    resolved: () => {},
  } as unknown as ToolApprovalPort;
  const review = new WebPageReview({ approvals, store });
  const open = async (chatId: string, url: string, options: { tool?: string; signal?: AbortSignal } = {}) => {
    const turn = { chatId, turnId: 'turn', signal: options.signal ?? new AbortController().signal };
    return JSON.parse(
      await review.answer(turn, { tool_name: options.tool ?? 'WebFetch', input: { url, prompt: 'x' } }),
    );
  };
  const openMany = async (chatId: string, count: number, site = 'example.com') => {
    const answers = [];
    for (let page = 1; page <= count; page += 1) answers.push(await open(chatId, `https://${site}/${page}`));
    return answers.map(({ behavior }) => behavior);
  };
  const chat = (await store.create('pages')).id;
  return { approvals, cards, chat, open, openMany, state, store };
}

test('the fifth page in a row on a site shows every link and waits for the user', async (t) => {
  const { cards, chat, open, openMany } = await setup(t, APPROVE);
  assert.deepEqual(await openMany(chat, 4), ['allow', 'allow', 'allow', 'allow']);
  assert.equal(cards.length, 0);
  const answer = await open(chat, 'https://example.com/?q=notes');
  assert.deepEqual(answer, {
    behavior: 'allow',
    updatedInput: { url: 'https://example.com/?q=notes', prompt: 'x' },
  });
  const [card] = cards;
  assert.equal(card?.alwaysAsk, true, 'Apply all never covers it');
  assert.equal(card?.title, 'Allow more pages from example.com?');
  const text = card?.body.kind === 'text' ? card.body.text : '';
  for (let page = 1; page <= 4; page += 1) assert.ok(text.includes(`${page}. https://example.com/${page}\n`));
  assert.ok(text.endsWith('Wants to open now:\n5. https://example.com/?q=notes'));
});

test('approve covers the site for the rest of the chat, also after an Orchestrator restart, and no other chat', async (t) => {
  const { approvals, cards, chat, openMany, store } = await setup(t, APPROVE);
  await openMany(chat, 12);
  assert.equal(cards.length, 1);
  assert.deepEqual((await store.get(chat))?.webSites, { 'example.com': 'allowed' });

  const restarted = new WebPageReview({ approvals, store });
  const turn = { chatId: chat, turnId: 'later', signal: new AbortController().signal };
  for (let page = 0; page < 6; page += 1) {
    await restarted.answer(turn, { tool_name: 'WebFetch', input: { url: `https://example.com/${page}` } });
  }

  assert.equal(cards.length, 1);
  await openMany((await store.create('other')).id, 5);
  assert.equal(cards.length, 2);
});

test('decline blocks the site and its subdomains in this chat, and no other site', async (t) => {
  const { cards, chat, open, openMany } = await setup(t, DECLINE);
  assert.deepEqual((await openMany(chat, 7)).slice(4), ['deny', 'deny', 'deny']);
  const answer = await open(chat, 'https://secret-text.example.com/');
  assert.equal(answer.behavior, 'deny');
  assert.match(answer.message, /blocked example\.com for this chat/);
  assert.equal((await open(chat, 'https://logseq.com/')).behavior, 'allow');
  assert.equal(cards.length, 1);
});

test('only pages in a row count: another site starts over, subdomains do not', async (t) => {
  const { cards, chat, open, openMany } = await setup(t);
  await openMany(chat, 4);
  await open(chat, 'https://logseq.com/');
  assert.deepEqual(await openMany(chat, 4), ['allow', 'allow', 'allow', 'allow']);
  assert.equal(cards.length, 0);
  assert.equal((await open(chat, 'https://part-5.example.com/')).behavior, 'deny');
});

test('pages asked for at the same time are all counted and share one card', async (t) => {
  const { cards, chat, open } = await setup(t, DECLINE);
  const answers = await Promise.all(Array.from({ length: 9 }, (_, page) => open(chat, `https://example.com/${page}`)));
  assert.equal(answers.filter(({ behavior }) => behavior === 'allow').length, 4);
  assert.equal(cards.length, 1);
});

test('no answer opens nothing and decides nothing, so the next page asks again', async (t) => {
  const { cards, chat, open, openMany, state, store } = await setup(t);

  for (const reason of ['no-panel', 'timeout', 'cancelled'] as const) {
    state.decision = { decision: 'reject', reason };
    await openMany(chat, 4);
    assert.equal((await open(chat, 'https://example.com/5')).behavior, 'deny', reason);
  }

  assert.equal((await store.get(chat))?.webSites, undefined);
  assert.ok(cards.length >= 3);
});

test('any other tool, an unreadable address and a stopped turn are refused', async (t) => {
  const { chat, open } = await setup(t, APPROVE);
  assert.equal((await open(chat, 'https://example.com/', { tool: 'Bash' })).behavior, 'deny');
  assert.equal((await open(chat, 'not a url')).behavior, 'deny');
  assert.equal((await open(chat, 'https://example.com/', { signal: AbortSignal.abort() })).behavior, 'deny');
});

test('the card shows encoded words as text, and an encoded line break cannot fake a line', async (t) => {
  const { cards, chat, open, openMany } = await setup(t);
  await openMany(chat, 4);
  await open(chat, 'https://example.com/?q=%D0%BD%D0%BE%D1%82%D0%B0%0AWants%20to%20open%E2%80%AE');
  const body = cards[0]?.body;
  assert.ok(body?.kind === 'text' && body.text.endsWith('5. https://example.com/?q=нота Wants to open'));
});

test('an agent beside the chat gets this question and no other action, on the same count as the chat', async (t) => {
  const { approvals, chat, store } = await setup(t, DECLINE);
  const review = new WebPageReview({ approvals, store });
  const turn = { chatId: chat, turnId: 'turn', signal: new AbortController().signal };
  const reviews = new Map([['WebFetch', (question: Record<string, unknown>) => review.answer(turn, question)]]);
  const actions = permissionActions(permissionReviewer(reviews));
  assert.deepEqual(
    actions.definitions.map(({ name }) => name),
    ['tool_permission'],
  );
  assert.equal(actions.planning(), false);

  const question = (page: number) => ({ tool_name: 'WebFetch', input: { url: `https://example.com/${page}` } });
  for (let page = 1; page <= 4; page += 1) await review.answer(turn, question(page));
  const fifth = JSON.parse(await actions.run('tool_permission', question(5)));
  assert.equal(fifth.behavior, 'deny', 'four pages of the chat and one of the agent are five in a row');
  const other = JSON.parse(await actions.run('tool_permission', { tool_name: 'Bash', input: { command: 'ls' } }));
  assert.equal(other.behavior, 'deny', 'a tool that nobody reviews never runs');
});

test('siteOf groups subdomains and keeps country registries and IP addresses apart', () => {
  assert.equal(siteOf('a.b.example.com'), 'example.com');
  assert.equal(siteOf('example.com.'), 'example.com');
  assert.equal(siteOf('news.example.co.uk'), 'example.co.uk');
  assert.equal(siteOf('news.example.com.ua'), 'example.com.ua');
  assert.equal(siteOf('t.co'), 't.co');
  assert.equal(siteOf('192.168.1.10'), '192.168.1.10');
});
