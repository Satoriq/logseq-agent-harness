import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  copySearchLimits,
  KRAKEN_SEARCH,
  NORMAL_SEARCH,
  SEARCH_MODE,
} from '../../core/src/contracts/search-settings.ts';
import { parseSharedPreferences } from '../../core/src/contracts/panel-state.ts';
import { KRAKEN_ALL_LEVELS } from '../../core/src/contracts/work-limits.ts';
import { searchButton, searchChoiceOf } from '../src/chat/model-controls/search-choice.ts';
import { restoredChoices } from '../src/chat/chat-view/view-decisions.ts';
import { prefStore } from '../src/settings/persisted-preferences/index.ts';
import type { StoredPrefs } from '../src/settings/persisted-preferences/index.ts';
import {
  canAddMode,
  findMode,
  isSameSearch,
  readSearchModes,
  storedSearchModes,
  withChangedMode,
  withNewMode,
  withoutMode,
} from '../src/settings/search-modes/index.ts';
import { MAX_CUSTOM_MODES, MAX_MODE_NAME_CHARS } from '../src/settings/search-modes/search-modes-constants.ts';
import { routeTab } from '../src/workspace/tab-layout/index.ts';
import type { Tab } from '../src/workspace/tab-layout/types.ts';

const settings = { ...NORMAL_SEARCH, notes: 12 };
const mine = { mode: 'mine', settings };

test('without anything saved there are two modes, and new chats search as Normal', () => {
  const modes = readSearchModes({});
  assert.deepEqual(
    modes.list.map(({ name, settings: values }) => [name, values]),
    [
      ['Normal', NORMAL_SEARCH],
      ['Kraken', KRAKEN_SEARCH],
    ],
  );
  assert.equal(modes.defaultId, SEARCH_MODE.normal);
  for (const mode of modes.list) {
    assert.equal(mode.settings.rrf, true);
    assert.equal(mode.settings.hybridWords, 0);
    assert.equal(mode.settings.hybridVectors, 0);
  }
  assert.ok(readSearchModes({ rrf: false }).list.every((mode) => !mode.settings.rrf));
});

test('the separate filter starts with the chat provider and respects saved choices', () => {
  const modes = withNewMode(readSearchModes({}), { id: 'mine', settings }).modes;
  for (const provider of ['claude', 'anthropic', 'codex', 'openai']) {
    const choice = searchChoiceOf({ chatId: null }, modes, provider);
    const luna = provider === 'codex' || provider === 'openai';
    assert.equal(choice.settings.filterProvider, provider);
    assert.equal(choice.settings.filterModel, luna ? 'gpt-6-luna' : 'claude-haiku-5-5');
    assert.equal(choice.settings.filterEffort, 'medium');
    assert.equal(searchButton(choice, modes).isOn, false);
    assert.deepEqual(searchChoiceOf({ chatId: 'saved', options: { search: mine } }, modes, provider), mine);
    assert.deepEqual(searchChoiceOf({ chatId: null }, { ...modes, defaultId: 'mine' }, provider), mine);
  }
});

test('custom modes keep separate agent limits and compare them by value', () => {
  const agentLimits = { ...copySearchLimits(settings), notes: 3 };
  const custom = { ...settings, agent: true, agentLimits };
  const { modes } = withNewMode(readSearchModes({}), { id: 'custom', settings: custom });
  const saved = readSearchModes({ prefSearchModes: storedSearchModes(modes) });
  const restored = findMode(saved, 'custom')?.settings;
  assert.ok(restored && isSameSearch(custom, restored));
  assert.equal(isSameSearch(custom, { ...custom, agentLimits: undefined }), false);
  assert.equal(isSameSearch(custom, { ...custom, agentLimits: { ...agentLimits, notes: 4 } }), false);
});

test('the built-in modes start from the numbers on the settings page', () => {
  const [normal, kraken] = readSearchModes({
    ...{ maxFoundPictures: 5000, chatAnswersPerSearch: 3, krakenLevelsUp: 'Infinite', krakenLevelsDown: '0' },
    ...{ krakenReportTokens: 5000, krakenWeb: false },
  }).list;
  assert.deepEqual([normal?.settings.pictures, normal?.settings.chatAnswers], [200, 3], 'the page has no maximum');
  assert.equal(normal?.settings.levelsUp, 1, 'the levels there are for Kraken');
  assert.equal(kraken?.settings.levelsUp, KRAKEN_ALL_LEVELS);
  assert.deepEqual(kraken?.settings.levelsDown, 0);
  assert.deepEqual([kraken?.settings.reportTokens, kraken?.settings.agentWeb], [5000, false]);

  assert.deepEqual(readSearchModes({ krakenLevelsUp: 'many' }).list[1]?.settings, KRAKEN_SEARCH);
});

test('a mode is saved with the default one, and damaged ones are left out', () => {
  const saved: StoredPrefs = {};
  const prefs = prefStore(
    () => saved,
    (patch) => Object.assign(saved, patch),
  );
  const start = prefs.get().searchModes;
  assert.ok(start);
  const { modes, mode } = withNewMode(start, { id: 'mine', settings });
  prefs.set({ searchModes: { ...withChangedMode(modes, mode.id, { name: 'Deep notes' }), defaultId: mode.id } });
  assert.ok(!saved.prefSearchModes?.includes('Kraken'), 'the built-in ones are not copied');
  const again = prefs.get().searchModes;
  assert.equal(again?.defaultId, 'mine');
  assert.deepEqual(again && findMode(again, 'mine'), { id: 'mine', name: 'Deep notes', settings });

  const damaged = [
    { id: 'a', name: 'Bad number', settings: { notes: 999 } },
    { id: SEARCH_MODE.normal, name: 'Fake Normal', settings },
    { id: 'b', name: '  ', settings },
    { id: 'c', name: 'n'.repeat(100), settings },
    { id: 'c', name: 'Twice', settings },
    'text',
  ];
  const read = readSearchModes({ prefSearchModes: JSON.stringify({ custom: damaged, defaultId: 'a' }) });
  assert.deepEqual(
    read.list.map(({ name }) => name),
    ['Normal', 'Kraken', 'n'.repeat(MAX_MODE_NAME_CHARS)],
  );
  assert.equal(read.defaultId, SEARCH_MODE.normal);
  assert.equal(readSearchModes({ prefSearchModes: 'not JSON' }).list.length, 2);
});

test('new modes get their own names, and a full list still reaches the Logseq AI app', () => {
  let modes = readSearchModes({});
  for (let count = 0; count < MAX_CUSTOM_MODES; count += 1) {
    assert.ok(canAddMode(modes));
    modes = withNewMode(modes, { id: crypto.randomUUID(), settings: { ...settings, reportTokens: 999_999_999 } }).modes;
  }
  assert.equal(canAddMode(modes), false);
  assert.deepEqual(
    modes.list.slice(2, 4).map(({ name }) => name),
    ['New mode', 'New mode 2'],
  );
  const longest = modes.list.reduce(
    (all, { id }) => withChangedMode(all, id, { name: 'n'.repeat(MAX_MODE_NAME_CHARS) }),
    modes,
  );
  const prefSearchModes = storedSearchModes(longest);
  assert.equal(parseSharedPreferences({ prefSearchModes }).prefSearchModes, prefSearchModes);
});

test('deleting the default mode makes Normal the default', () => {
  const { modes } = withNewMode(readSearchModes({}), { id: 'mine', settings });
  assert.equal(withoutMode({ ...modes, defaultId: 'mine' }, 'mine').defaultId, SEARCH_MODE.normal);
  assert.equal(withoutMode({ ...modes, defaultId: SEARCH_MODE.kraken }, 'mine').defaultId, SEARCH_MODE.kraken);
});

test('a new chat takes the default mode, an old one goes on as it was, and a choice stays with its chat', () => {
  const modes = { ...readSearchModes({}), defaultId: SEARCH_MODE.kraken };
  assert.equal(searchChoiceOf({ chatId: null }, modes).mode, SEARCH_MODE.kraken);
  assert.equal(searchChoiceOf({ chatId: 'old' }, modes).mode, SEARCH_MODE.normal);
  assert.deepEqual(searchChoiceOf({ chatId: 'old', options: { search: mine } }, modes), mine);
  const damaged = { search: { mode: 'mine', settings: { ...settings, notes: 999 } } };
  assert.equal(searchChoiceOf({ chatId: 'old', options: damaged }, modes).mode, SEARCH_MODE.normal);
});

test('another model keeps the search, and so does a chat that is opened again', () => {
  const tab: Tab = { id: 't', chatId: 'c', provider: 'claude', options: { search: mine, fast: true } };
  routeTab(tab, 'orchestrator', { provider: 'codex', model: 'gpt' });
  assert.deepEqual(tab.options, { search: mine });

  const chat = { id: 'c', title: 'Chat', createdAt: 1, updatedAt: 1, provider: 'claude', options: { search: mine } };
  assert.deepEqual(restoredChoices({ id: 't', chatId: 'c' }, chat)?.options, { search: mine });
  assert.deepEqual(restoredChoices({ id: 't', chatId: 'c', provider: 'codex' }, chat)?.options, { search: mine });
});

test('the button names the mode, and is marked only when the chat searches differently', () => {
  const modes = readSearchModes({});
  const normal = searchChoiceOf({ chatId: null }, modes);
  assert.deepEqual([searchButton(normal, modes).isOn, searchButton(normal, modes).label], [false, 'Search: Normal']);
  const changed = searchButton({ ...normal, settings }, modes);
  assert.deepEqual([changed.isOn, changed.label], [true, 'Search: Normal, changed for this chat']);
  const kraken = searchButton({ mode: SEARCH_MODE.kraken, settings: KRAKEN_SEARCH }, modes);
  assert.match(kraken.title, /separate agent/u);
  assert.match(searchButton(mine, modes).label, /own settings/u, 'its mode was deleted');
});
