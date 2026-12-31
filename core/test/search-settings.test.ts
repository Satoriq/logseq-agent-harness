import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  KRAKEN_SEARCH,
  NORMAL_SEARCH,
  readSearchChoice,
  readSearchSettings,
  SEARCH_NUMBER_KEYS,
  SEARCH_RANGE,
  searchNumber,
  searchSettingsOf,
} from '../src/contracts/search-settings.ts';

test('both built-in modes hold only values that the Orchestrator accepts, also after the trip through JSON', () => {
  for (const settings of [NORMAL_SEARCH, KRAKEN_SEARCH]) {
    assert.deepEqual(readSearchSettings(JSON.parse(JSON.stringify(settings))), settings);
  }
  assert.equal(NORMAL_SEARCH.rephrasings, 1);
  assert.equal(NORMAL_SEARCH.chatSummaryPercent, 25);
});

test('missing settings are as in every chat, and wrong ones are refused by name', () => {
  assert.deepEqual(readSearchSettings({}), NORMAL_SEARCH);
  assert.deepEqual(readSearchSettings({ notes: 3, extra: 'x' }), { ...NORMAL_SEARCH, notes: 3 });

  for (const key of SEARCH_NUMBER_KEYS) {
    const { min, max } = SEARCH_RANGE[key];
    assert.equal(searchNumber(key, min), min);
    assert.equal(searchNumber(key, max), max);
    for (const wrong of [min - 1, max + 1, min + 0.5, '3', null, Number.NaN]) {
      assert.throws(() => readSearchSettings({ [key]: wrong }), new RegExp(`"${key}"`, 'u'));
    }
  }

  assert.throws(() => readSearchSettings({ agent: 'yes' }), /"agent" must be true or false/u);
  assert.throws(() => readSearchSettings({ agentContext: 'all' }), /"agentContext" must be one of chat, question/u);
});

test('agent limits validate like chat limits and only copy search fields', () => {
  const settings = readSearchSettings({ notes: 4, agent: true, agentLimits: { webPages: 3, agent: false } });
  assert.equal(settings.agentLimits?.notes, 4);
  assert.equal(settings.agentLimits?.webPages, 3);
  assert.equal(settings.webPages, 0);
  assert.ok(settings.agentLimits && !('agent' in settings.agentLimits));
  assert.deepEqual(readSearchSettings(JSON.parse(JSON.stringify(settings))), settings);
  assert.throws(() => readSearchSettings({ agentLimits: { passes: 0 } }), /passes/);
  assert.throws(() => readSearchSettings({ agentLimits: false }), /Agent limits/);
});

test('a choice needs a short id, and a chat without one searches as Normal', () => {
  assert.throws(() => readSearchChoice({ settings: {} }));
  assert.throws(() => readSearchChoice({ mode: 'm'.repeat(65), settings: {} }));
  assert.deepEqual(readSearchChoice({ mode: 'mine' }), { mode: 'mine', settings: NORMAL_SEARCH });
  assert.equal(searchSettingsOf(undefined), NORMAL_SEARCH);
  assert.equal(searchSettingsOf({}), NORMAL_SEARCH);
});

test('Kraken is asked for a minimum of searches, and Normal has none', () => {
  for (const key of ['searches', 'webSearches', 'webPages'] as const) {
    assert.equal(NORMAL_SEARCH[key], 0, key);
    assert.ok(KRAKEN_SEARCH[key] > 0, key);
  }

  assert.ok(KRAKEN_SEARCH.passes > NORMAL_SEARCH.passes);
});

test('Normal ignores a stale agent switch while custom modes keep it', () => {
  assert.equal(readSearchChoice({ mode: 'normal', settings: KRAKEN_SEARCH }).settings.agent, false);
  assert.equal(readSearchChoice({ mode: 'mine', settings: KRAKEN_SEARCH }).settings.agent, true);
});

test('cutoffs round-trip independent agent values, including inherited and zero thresholds', () => {
  const settings = readSearchSettings({
    bm25Cutoff: 0.8,
    gemmaCutoff: 0.65,
    agentLimits: { bm25Cutoff: null, gemmaCutoff: 0 },
  });
  assert.equal(settings.bm25Cutoff, 0.8);
  assert.equal(settings.gemmaCutoff, 0.65);
  assert.equal(settings.agentLimits?.bm25Cutoff, null);
  assert.equal(settings.agentLimits?.gemmaCutoff, 0);
  assert.deepEqual(readSearchSettings(JSON.parse(JSON.stringify(settings))), settings);
  for (const bad of [-1, 1.01, NaN, '0.5', false]) {
    assert.throws(() => readSearchSettings({ bm25Cutoff: bad }), /bm25Cutoff/);
    assert.throws(() => readSearchSettings({ agentLimits: { gemmaCutoff: bad } }), /gemmaCutoff/);
  }
});
