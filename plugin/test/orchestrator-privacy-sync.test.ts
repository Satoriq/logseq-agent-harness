import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  orchestratorGraphName,
  mergeRestrictions,
  syncOrchestratorPrivacy,
} from '../src/app/orchestrator-privacy-sync.ts';
import type { OrchestratorPrivacyState } from '../src/app/orchestrator-privacy-sync.ts';
import type { PluginPrivacySnapshot } from '../src/engine/privacy-store/index.ts';

const snapshot = (pills: PluginPrivacySnapshot['pills'], bannedWords: string[] = []): PluginPrivacySnapshot => ({
  version: 3,
  graph: 'logseq_db_Work',
  staticRules: { deny: [], allow: [] },
  pills,
  bannedWords,
  updatedAt: 1,
});

function harness(orchestratorState: OrchestratorPrivacyState, own: PluginPrivacySnapshot) {
  let stored = own;
  const sent: unknown[] = [];
  const steps: string[] = [];
  const orchestrator = {
    settings: async () => orchestratorState,
    syncPrivacy: async (sync: unknown) => {
      steps.push('lists');
      sent.push(sync);
    },
  };
  const options = {
    orchestrator,
    openGraph: async () => void steps.push('graph'),
    graph: 'logseq_db_Work',
    load: async () => stored,
    update: async (
      _graph: string,
      update: (
        current: PluginPrivacySnapshot,
      ) =>
        | Pick<PluginPrivacySnapshot, 'staticRules' | 'pills' | 'bannedWords'>
        | Promise<Pick<PluginPrivacySnapshot, 'staticRules' | 'pills' | 'bannedWords'>>,
    ) => {
      stored = { ...stored, ...(await update(stored)), updatedAt: 2 };
      return stored;
    },
  };
  return { options, sent, steps, stored: () => stored };
}

test("the Orchestrator uses the CLI graph name, without Logseq's logseq_db_ prefix", () => {
  assert.equal(orchestratorGraphName('logseq_db_AI Sandbox'), 'AI Sandbox');
  assert.equal(orchestratorGraphName('Notes'), 'Notes');
});

test("only restrictions come over from the Orchestrator's older list; a rule moves to the stricter list, never back", () => {
  const merged = mergeRestrictions(
    { local: ['#private', 'Salary'], cloud: ['#public', 'Diary'], none: [] },
    { local: ['diary', '#health'], cloud: ['#public', '#everything', '#private'], none: ['salary', 'Secrets'] },
  );
  assert.deepEqual(merged, {
    local: ['#private', 'diary', '#health'],
    cloud: ['#public'],
    none: ['salary', 'Secrets'],
  });
  assert.equal(merged.cloud.includes('#everything'), false, 'a Cloud rule would make notes more visible');
});

test("the first sync merges and saves, later syncs just send the panel's lists", async () => {
  const first = harness(
    {
      graph: 'Work',
      bannedWords: ['Acme'],
      privacy: { rules: { local: ['#private', 'Clients'], cloud: ['#all'], none: [] }, syncedGraphs: [] },
    },
    snapshot({ local: ['#private'], cloud: [], none: [] }, ['acme', 'Project X']),
  );
  await syncOrchestratorPrivacy(first.options);
  assert.deepEqual(first.stored().pills, { local: ['#private', 'Clients'], cloud: ['#all'], none: [] });
  assert.deepEqual(
    first.stored().bannedWords,
    ['acme', 'Project X'],
    'case-insensitive duplicates are not added twice',
  );
  assert.deepEqual(first.sent, [
    {
      graph: 'Work',
      rules: { local: ['#private', 'Clients'], cloud: ['#all'], none: [] },
      staticRules: { deny: [], allow: [] },
      bannedWords: ['acme', 'Project X'],
    },
  ]);

  const later = harness(
    {
      graph: 'Work',
      bannedWords: ['Other'],
      privacy: { rules: { local: ['Clients'], cloud: [], none: ['Old'] }, syncedGraphs: ['Work'] },
    },
    snapshot({ local: ['#private'], cloud: [], none: [] }),
  );
  await syncOrchestratorPrivacy(later.options);
  assert.equal(later.stored().updatedAt, 1, "nothing merged once the Orchestrator has the panel's lists");
  assert.deepEqual(later.sent, [
    {
      graph: 'Work',
      rules: { local: ['#private'], cloud: [], none: [] },
      staticRules: { deny: [], allow: [] },
      bannedWords: [],
    },
  ]);
});

test('a sync opens the graph and then always sends its lists, which the Orchestrator waits for', async () => {
  const privacy = { rules: { local: [], cloud: [], none: [] }, syncedGraphs: ['Work'] };
  const own = snapshot({ local: ['#private'], cloud: [], none: [] });
  const known = harness({ graph: 'Home', privacy }, own);
  await syncOrchestratorPrivacy(known.options);
  assert.deepEqual(known.steps, ['graph', 'lists'], 'they can have changed while another window had the Orchestrator');

  const slow = harness({ graph: 'Home', privacy }, own);
  slow.options.openGraph = async () => Promise.reject(new Error('busy'));
  await assert.rejects(syncOrchestratorPrivacy(slow.options), /busy/);
  assert.deepEqual(slow.steps, [], 'lists that arrive before the graph would not count for it');

  const first = harness({ graph: 'Work', privacy: { ...privacy, syncedGraphs: [] } }, own);
  await syncOrchestratorPrivacy(first.options);
  assert.deepEqual(first.steps, ['graph', 'lists']);
});

test("another graph's banned words stay out, and an Orchestrator that can't take lists stops the send", async () => {
  const other = harness(
    {
      graph: 'Home',
      bannedWords: ['Home words'],
      privacy: { rules: { local: ['#private'], cloud: [], none: [] }, syncedGraphs: [] },
    },
    snapshot({ local: ['#private'], cloud: [], none: [] }),
  );
  await syncOrchestratorPrivacy(other.options);
  assert.deepEqual(other.stored().bannedWords, []);
  const old = harness({ graph: 'Work' }, snapshot({ local: ['#private'], cloud: [], none: [] }));
  await assert.rejects(syncOrchestratorPrivacy(old.options), /too old/);
  assert.deepEqual(old.sent, []);
  const older = harness(
    { graph: 'Work', privacy: { rules: { local: ['Clients'], cloud: [], none: [] } } },
    snapshot({ local: ['#private'], cloud: [], none: [] }),
  );
  await assert.rejects(syncOrchestratorPrivacy(older.options), /too old/);
  assert.equal(older.stored().updatedAt, 1, 'nothing is merged from an Orchestrator that cannot take the lists back');
});

test('deny and allow rules go to an Orchestrator that takes them, and stop the send to one that would drop them', async () => {
  const staticRules = { deny: ['Diary'], allow: [] };
  const own = { ...snapshot({ local: ['#private'], cloud: [], none: [] }), staticRules };
  const privacy = { rules: { local: [], cloud: [], none: [] }, syncedGraphs: ['Work'] };
  const current = harness({ graph: 'Work', privacy: { ...privacy, acceptsStaticRules: true } }, own);
  await syncOrchestratorPrivacy(current.options);
  assert.deepEqual((current.sent[0] as { staticRules: unknown }).staticRules, staticRules);

  const older = harness({ graph: 'Work', privacy }, own);
  await assert.rejects(syncOrchestratorPrivacy(older.options), /static privacy rules/);
  assert.deepEqual(older.sent, []);
});

test('conflicting Cloud lists stop the first sync without replacing either list', async () => {
  const own = snapshot({ local: [], cloud: ['Personal'], none: [] });
  const state = harness(
    {
      graph: 'Work',
      privacy: { rules: { local: [], cloud: ['Business'], none: [] }, syncedGraphs: [] },
    },
    own,
  );
  await assert.rejects(syncOrchestratorPrivacy(state.options), /no shared rules/);
  assert.equal(state.stored(), own);
  assert.deepEqual(state.sent, []);
});
