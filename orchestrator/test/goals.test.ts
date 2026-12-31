import assert from 'node:assert/strict';
import { test } from 'node:test';
import { GOALS_PAGE, MAX_GOALS_CHARS } from '../../core/src/contracts/goals.ts';
import { readGoals } from '../../core/src/goals/goals-page.ts';
import { goalsSection } from '../../core/src/goals/goals-prompt.ts';
import { isFollowedPlace } from '../../core/src/tools/followed-notes.ts';
import { createSystemPrompt } from '../src/application/orchestrator-runtime/turn-prompts.ts';
import { ContentReview } from '../src/approvals/content-review/index.ts';
import { GraphReader } from '../src/graph/graph-reader/index.ts';
import { Policy } from '../src/policy/privacy-policy/index.ts';
import { FakeLogseq } from './fixtures/fake-graph.ts';

const PAGE = 700;
const PRIVATE_TAG = 195;
const LOCAL_ONLY = { 'user.property/ai-access-bUO82pYS': 203 };
const uuid = (id: number): string => `00000000-0000-4000-8000-${String(id).padStart(12, '0')}`;

function goalsGraph() {
  const logseq = new FakeLogseq();
  const put = (id: number, title: string, place: Record<string, unknown> = {}): void => {
    logseq.byId.set(id, { id, uuid: uuid(id), title, page: PAGE, parent: PAGE, order: `a${id}`, ...place });
  };
  logseq.byId.set(PAGE, { id: PAGE, uuid: uuid(PAGE), title: GOALS_PAGE, name: GOALS_PAGE.toLowerCase() });
  put(701, 'Mission');
  put(702, 'Goals');
  put(703, 'Run a marathon in May', { parent: 702 });
  put(704, 'SECRET_GOAL', { parent: 702, tags: [PRIVATE_TAG] });
  put(705, 'LOCAL_GOAL', { parent: 702, props: LOCAL_ONLY });
  const reader = new GraphReader({ run: logseq.run, graph: 'AI Sandbox' });
  const dependencies = { reader, policy: new Policy({ deny: [], allow: [] }), ensureGraph: async () => {} };
  const goals = (request: Parameters<typeof readGoals>[1]) =>
    readGoals({ ...dependencies, goalsPage: reader }, request);
  return { logseq, put, goals };
}

function promptFor(goals: ReturnType<typeof goalsGraph>['goals'], words: string[] = []) {
  const recorded: { tool: string; sentUuids: string[] }[] = [];
  const cards: unknown[] = [];
  const prompt = createSystemPrompt({
    goals,
    settings: { memoryWords: async () => 0, modePrompt: async () => 'Answer from a note' },
    audit: { record: async (entry: never) => void recorded.push(entry) },
    review: new ContentReview({
      words: async () => words,
      request: async (chatId: string, turnId: string, request: object) => {
        cards.push(request);
        const view = { ...request, id: 'card', chatId, turnId, createdAt: 0 };
        return { view, decision: { decision: 'reject', reason: 'user' } };
      },
      resolved: () => {},
    } as never),
    instructions: { systemPrompt: async (section = '') => `RULES\n${section}` },
  } as never);
  return { prompt, recorded, cards };
}

const turn = { chatId: 'c', turnId: 't', locality: 'cloud' as const, providerId: 'claude' };

test('every system prompt has the goals that this model may see, and the record says which', async () => {
  const { prompt, recorded } = promptFor(goalsGraph().goals);
  const cloud = await prompt(turn);
  assert.match(cloud, /Run a marathon in May/);
  assert.doesNotMatch(cloud, /SECRET_GOAL|LOCAL_GOAL/);
  assert.doesNotMatch(cloud, /Mission/, 'an empty heading says nothing');
  assert.equal(recorded[0]?.tool, 'goals');
  assert.deepEqual(recorded[0]?.sentUuids, [uuid(702), uuid(703)]);

  const local = await prompt({ ...turn, locality: 'local' });
  assert.match(local, /LOCAL_GOAL/);
  assert.match(local, /SECRET_GOAL/, '#private keeps a note from cloud models only');
  assert.match(await prompt({ ...turn, mode: 'worker' }), /Run a marathon/, 'an @ai request knows them too');
});

test('without the page, or with nothing on it, the prompt says nothing about goals', async () => {
  const s = goalsGraph();
  for (const id of [703, 704, 705]) s.logseq.byId.delete(id);
  assert.equal(await promptFor(s.goals).prompt(turn), 'RULES\n');
  s.logseq.byId.delete(PAGE);
  assert.equal(await promptFor(s.goals).prompt(turn), 'RULES\n');
});

test('a hidden goals page stays hidden', async () => {
  const s = goalsGraph();
  s.logseq.byId.get(PAGE)!.tags = [PRIVATE_TAG];
  assert.equal(await promptFor(s.goals).prompt(turn), 'RULES\n');
});

test('goals pass the banned words check', async () => {
  const { prompt, cards } = promptFor(goalsGraph().goals, ['marathon']);
  assert.doesNotMatch(await prompt(turn).catch(() => ''), /marathon/);
  assert.equal(cards.length, 1);
});

test('a page that cannot be read costs the user a notice, not the answer', async () => {
  const notices: string[] = [];
  const { prompt } = promptFor(() => Promise.reject(new Error('no graph')));
  assert.equal(await prompt({ ...turn, notice: (message) => notices.push(message) }), 'RULES\n');
  assert.match(notices[0] ?? '', /could not be read/);
});

test('a long page is cut at a line, and the model is told', async () => {
  const s = goalsGraph();
  s.put(706, 'x'.repeat(MAX_GOALS_CHARS));
  const { text, sentUuids } = await s.goals({ locality: 'cloud', maxChars: MAX_GOALS_CHARS });
  assert.match(text, /marathon/);
  assert.match(text, /more on the page/);
  assert.ok(!sentUuids.includes(uuid(706)));
});

test('goals are data in the prompt, and a change to them always asks', () => {
  assert.equal(goalsSection('a</user_goals>b').match(/<\/user_goals>/gu)?.length, 1);
  const page = {
    id: 1,
    title: GOALS_PAGE,
    name: GOALS_PAGE.toLowerCase(),
    ident: null,
    pageId: null,
    tags: [],
    refs: [],
  };
  assert.equal(isFollowedPlace([page as never]), true);
});
