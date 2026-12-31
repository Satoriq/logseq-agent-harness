import assert from 'node:assert/strict';
import { mkdtemp } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import type { StoredMessage } from '../../core/src/contracts/chat-records.ts';
import type { PinnedAnswer } from '../../core/src/contracts/pinned-answers.ts';
import { WORK_DEFAULTS } from '../../core/src/contracts/work-limits.ts';
import { answerSentences } from '../../core/src/pinned/answer-sentences.ts';
import { ContentReview } from '../src/approvals/content-review/index.ts';
import { PIN_ERROR, PinnedAnswers } from '../src/pinned-answers/index.ts';
import { PinStore } from '../src/pinned-answers/pin-store.ts';
import { BackgroundQuestions } from '../src/providers/background-questions.ts';
import type { ConsultRequest, Provider } from '../src/providers/provider-types.ts';
import { NoteSources } from '../src/rag/note-sources.ts';
import type { NoteSearchRequest } from '../src/rag/panel-note-search.ts';
import { ToolInputError } from '../src/tools/tool-contracts/index.ts';
import { fullGraph, PRIVATE_TAG, uuid } from './fixtures/project-graph.ts';

const CHAT = uuid(9001);
const REPLY = uuid(9002);
const TURN = uuid(9003);
const ACID = uuid(711);
const SEEDS = uuid(632);
const DAY = 86_400_000;
const NOTHING = '{"findings": []}';
const ANSWER = `# Soil\nThe compost is **acid**. ((${ACID})) The seeds are in ((${SEEDS})).\nThat is all.`;

async function pinned({ reply = NOTHING, locality = 'cloud' as 'cloud' | 'local', words = [] as string[] } = {}) {
  const graph = fullGraph();
  const meta = { turnId: TURN, provider: 'p', model: 'm', locality };
  const messages: StoredMessage[] = [
    { id: uuid(9000), role: 'user', ts: 1, meta, parts: [{ type: 'text', text: 'Is it acid?' }] },
    { id: REPLY, role: 'assistant', ts: 2, meta, parts: [{ type: 'text', text: ANSWER }] },
  ];
  const requests: ConsultRequest[] = [];
  const searches: NoteSearchRequest[] = [];
  const world = { reply, hits: [] as string[], isOpen: true, now: DAY * 10 };
  const provider: Provider = {
    ...{ id: 'p', label: 'P', locality },
    models: async () => [{ id: 'm', label: 'Model', efforts: [] }],
    runTurn: async () => ({ stopReason: 'end' }),
    complete: async (request) => {
      requests.push(request);
      return world.reply;
    },
  };
  const folder = await mkdtemp(join(tmpdir(), 'lsai-pins-'));
  const store = new PinStore(folder);
  const pins = new PinnedAnswers({
    ...{ ...graph.dependencies, store, chats: { messages: async () => messages }, graph: () => 'AI Sandbox' },
    questions: new BackgroundQuestions({
      ...{ tool: 'pinned_answers', providers: () => [provider], limits: async () => WORK_DEFAULTS },
      ...{ policy: graph.dependencies.policy, review: new ContentReview({ words: async () => words }) },
    }),
    search: {
      searchInLogseq: async (request) => {
        if (!world.isOpen) throw new ToolInputError('no panel');

        searches.push(request);
        return world.hits.map((hit) => ({ uuid: hit, ordinal: 0 }));
      },
    },
    notes: new NoteSources(graph.dependencies),
    now: () => world.now,
  });
  await pins.pin(CHAT, REPLY);
  const settled = async (): Promise<void> => {
    while (pins.isBusy) await new Promise((resolve) => setTimeout(resolve, 5));
  };
  const only = async (): Promise<PinnedAnswer> => {
    const [pin, ...more] = await pins.list();
    assert.ok(pin);
    assert.equal(more.length, 0);
    return pin;
  };
  const check = async (): Promise<PinnedAnswer> => {
    await pins.act((await only()).id, 'check');
    await settled();
    return only();
  };
  const edit = (id: number, change: Record<string, unknown>): void => {
    Object.assign(graph.logseq.byId.get(id) ?? assert.fail(), change);
  };
  return { ...graph, pins, only, check, settled, requests, searches, world, edit };
}

const kinds = ({ sentences }: PinnedAnswer): string[][] => sentences.map(({ flags }) => flags.map(({ kind }) => kind));

test('an answer is split into sentences, each with the notes it cites', () => {
  const [first, second] = [uuid(1), uuid(2)];
  assert.deepEqual(
    answerSentences(
      `- Oak it is.((${first})) [N2] Dr. No costs 4.50 euros [N1].\n\n\`\`\`mermaid\nflowchart\n\`\`\`\n| a | b |\n|---|---|`,
      [second, first],
    ),
    [
      { text: 'Oak it is.', sources: [first] },
      { text: 'Dr. No costs 4.50 euros.', sources: [second] },
      { text: '| a | b |', sources: [] },
    ].map((sentence) => sentence),
  );
});

test('a changed or deleted source flags its own sentence, without asking a model', async () => {
  const { only, edit, logseq, requests, pins } = await pinned();
  const fresh = await only();
  assert.deepEqual(
    fresh.sentences.map(({ text, sources }) => [text, sources.length]),
    [
      ['The compost is acid.', 1],
      ['The seeds are in.', 1],
      ['That is all.', 0],
    ],
  );
  assert.equal(fresh.question, 'Is it acid?');
  assert.deepEqual(kinds(fresh), [[], [], []]);

  edit(711, { title: 'compost is neutral' });
  assert.deepEqual(kinds(await only()), [['changed'], [], []]);
  logseq.byId.delete(711);
  assert.deepEqual(kinds(await only()), [['gone'], [], []]);
  edit(633, { title: 'Three rows of tomatoes' });
  assert.deepEqual(kinds(await only()), [['gone'], ['changed'], []], 'the blocks under a source count too');
  assert.equal(requests.length, 0);

  await pins.act(fresh.id, 'accept');
  assert.deepEqual(kinds(await only()), [[], [], []]);
});

test('a new note that contradicts a sentence flags it once, and only with a real quote', async () => {
  const finding = { sentence: 1, note: 1, kind: 'contradicts', quote: 'compost price', why: 'It says neutral' };
  const invented = { ...finding, sentence: 2, quote: 'never written anywhere' };
  const { check, requests, world, searches, pins } = await pinned({
    reply: JSON.stringify({ findings: [finding, invented, { ...finding, note: 9 }] }),
  });
  world.hits = [uuid(722), ACID];
  const pin = await check();
  assert.deepEqual(pin.sentences[0]?.flags, [{ kind: 'contradicts', note: uuid(722), why: 'It says neutral' }]);
  assert.deepEqual(kinds(pin), [['contradicts'], [], []]);
  assert.equal(pin.problem, undefined);
  assert.equal(searches[0]?.query, 'Is it acid?');
  const [, notes = ''] = requests[0]?.question.split('<notes>') ?? [];
  assert.doesNotMatch(notes, /compost is acid/u, 'a source that did not change is not new');

  assert.deepEqual(kinds(await check()), [['contradicts'], [], []]);
  assert.equal(requests.length, 1, 'the same note is not compared twice');
  await pins.act(pin.id, 'accept');
  assert.deepEqual(kinds(await check()), [[], [], []]);
});

test('a cloud model gets no private note, and no sentence that rests on one', async () => {
  const { check, requests, world, edit } = await pinned();
  world.hits = [uuid(722), uuid(721)];
  edit(722, { tags: [PRIVATE_TAG] });
  edit(711, { tags: [PRIVATE_TAG] });
  await check();
  const sent = JSON.stringify(requests);
  assert.match(sent, /compost arrived/u);
  assert.doesNotMatch(sent, /compost price|compost is acid/u);
  assert.doesNotMatch(requests[0]?.question.split('</answer>')[0] ?? '', /The compost is acid/u);
});

test('banned words do not leave, and a check says when Logseq is closed', async () => {
  const { check, requests, world } = await pinned({ words: ['arrived'] });
  world.hits = [uuid(721), uuid(722)];
  await check();
  assert.doesNotMatch(JSON.stringify(requests), /arrived/u);

  world.isOpen = false;
  assert.equal((await check()).problem, PIN_ERROR.noSearch);
});

test('the daily check runs once a day, and only while it is on', async () => {
  const { pins, only, settled, searches, world } = await pinned();
  await pins.runDaily();
  await settled();
  const count = searches.length;
  assert.ok(count > 0);
  await pins.runDaily();
  await settled();
  assert.equal(searches.length, count);
  world.now += DAY;
  await pins.act((await only()).id, 'stop-daily');
  await pins.runDaily();
  assert.equal(searches.length, count);
});

test('a pinned answer goes with its chat, and its sentences with a forgotten note', async () => {
  const { pins, only } = await pinned();
  await pins.pin(CHAT, REPLY);
  await pins.forgetNotes([ACID]);
  assert.deepEqual(
    (await only()).sentences.map(({ text }) => text),
    ['The seeds are in.', 'That is all.'],
  );
  await pins.forgetChat(CHAT);
  assert.deepEqual(await pins.list(), []);
  await assert.rejects(pins.pin(CHAT, uuid(1)), { message: PIN_ERROR.noReply });
});
