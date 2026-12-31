import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { PluginPrivacySnapshot } from '../src/engine/privacy-store/index.ts';
import { apiKeyListFailure } from '../src/settings/api-key-settings/index.ts';
import { API_KEY_TEXT } from '../src/settings/api-key-settings/api-key-settings-constants.ts';
import { serverRowDetail } from '../src/chat/mcp-picker/mcp-menu.ts';
import { MCP_SERVER_TEXT } from '../src/settings/mcp-server-settings/mcp-server-settings-constants.ts';
import { serverDetail, serverListFailure } from '../src/settings/mcp-server-settings/mcp-server-view.ts';
import {
  NATIVE_MODEL_CLASS,
  NATIVE_MODEL_TEXT,
} from '../src/settings/native-model-settings/native-model-settings-constants.ts';
import {
  formatBytes,
  localModelView,
  noteSearchButtonLabel,
  noteSearchStepClassName,
} from '../src/settings/native-model-settings/native-model-status.ts';
import type { LocalModelState, NativeModelTaskStatus } from '../src/settings/native-model-settings/types.ts';
import {
  addBannedWord,
  addHidingRule,
  addSharedRule,
  hidingRules,
  removeBannedWord,
  removeSharedRule,
  replaceStaticRules,
  ruleLines,
  setHiddenFrom,
} from '../src/settings/native-privacy-settings/privacy-policy-edits.ts';

const GB = 1_000_000_000;
const modelName = 'Qwen';
const model = { id: 'onnx/qwen', label: modelName, note: 'fast', bytes: 2 * GB };

function task(state: NativeModelTaskStatus['state'], phase: NativeModelTaskStatus['phase']): NativeModelTaskStatus {
  return { state, phase, detail: '' };
}

function viewLine(current: LocalModelState, isConfirming = false): string {
  const view = localModelView(model, current, isConfirming);
  return [view.isChecked, view.isDisabled, view.actions, view.status].join(' | ');
}

function policy(): PluginPrivacySnapshot {
  return {
    version: 3,
    graph: 'Demo',
    updatedAt: 1,
    staticRules: { deny: ['#secret'], allow: [] },
    pills: { local: ['#private'], cloud: ['work'], none: [] },
    bannedWords: ['password'],
  };
}

test('an Orchestrator without the API-key routes is told apart from one that does not answer', () => {
  assert.equal(apiKeyListFailure(new Error('404 Not found')), API_KEY_TEXT.outdatedOrchestrator);
  assert.equal(apiKeyListFailure(new Error('Route not found')), API_KEY_TEXT.outdatedOrchestrator);
  assert.equal(apiKeyListFailure(new TypeError('Failed to fetch')), API_KEY_TEXT.offlineOrchestrator);
  assert.equal(apiKeyListFailure('404'), API_KEY_TEXT.offlineOrchestrator);
});

test('an MCP server says whether it is on, how many tools it has and how its token is kept', () => {
  const url = 'https://example.com/mcp';
  const server = { id: '1', name: 'Tracker', url, enabled: true, hasToken: false };
  assert.equal(serverDetail(server), `On · ${url}`);
  assert.equal(serverDetail({ ...server, tools: ['a'], hasToken: true }), `On, 1 tool · token saved · ${url}`);
  assert.equal(
    serverDetail({ ...server, enabled: false, tools: ['a'], hasToken: true, unencrypted: true }),
    `Off · token saved, not encrypted · ${url}`,
  );
  const signedIn = { ...server, hasToken: true, hasSignIn: true };
  assert.equal(serverDetail(signedIn), `On · signed in · ${url}`);
  assert.equal(serverDetail({ ...signedIn, needsSignIn: true }), `On · sign in again from the + menu · ${url}`);
  assert.equal(serverRowDetail({ ...signedIn, tools: ['a'] }), '1 tool · example.com');
  assert.equal(serverRowDetail({ ...signedIn, needsSignIn: true }), 'Sign in again · example.com');
  assert.equal(serverListFailure(new Error('not found')), MCP_SERVER_TEXT.outdatedOrchestrator);
  assert.equal(serverListFailure(new TypeError('Failed to fetch')), MCP_SERVER_TEXT.offlineOrchestrator);
});

test('download sizes read in whole megabytes below a gigabyte and one decimal above', () => {
  assert.equal(formatBytes(2 * GB), '2.0 GB');
  assert.equal(formatBytes(1_449_000_000), '1.4 GB');
  assert.equal(formatBytes(734_000_000), '734 MB');
  assert.equal(formatBytes(10), '1 MB');
});

test('the note-search button names the running step or the next action', () => {
  assert.equal(noteSearchButtonLabel(task('working', 'download')), NATIVE_MODEL_TEXT.working.download);
  assert.equal(noteSearchButtonLabel(task('working', 'index')), NATIVE_MODEL_TEXT.working.index);
  assert.equal(noteSearchButtonLabel(task('ready', 'ready')), NATIVE_MODEL_TEXT.rebuild);
  assert.equal(noteSearchButtonLabel(task('error', 'index')), NATIVE_MODEL_TEXT.retry);
  assert.equal(noteSearchButtonLabel(task('idle', 'download')), NATIVE_MODEL_TEXT.build);
});

test('note-search steps before the running one are complete, and all are once the index is ready', () => {
  const { step, stepActive, stepComplete } = NATIVE_MODEL_CLASS;
  const steps = (current: NativeModelTaskStatus): string[] =>
    (['download', 'prepare', 'index'] as const).map((phase) => noteSearchStepClassName(current, phase));
  assert.deepEqual(steps(task('working', 'prepare')), [`${step} ${stepComplete}`, `${step} ${stepActive}`, step]);
  assert.deepEqual(steps(task('ready', 'ready')), Array(3).fill(`${step} ${stepComplete}`));
  assert.deepEqual(steps(task('error', 'index')), [`${step} ${stepComplete}`, `${step} ${stepComplete}`, step]);
  assert.deepEqual(steps(task('idle', 'download')), [step, step, step]);
});

test('a model row shows progress, locks while busy, and asks before deleting', () => {
  assert.equal(viewLine({ state: 'missing' }), 'false | false | none | ');
  assert.equal(
    viewLine({ state: 'installing', bytes: GB / 2 }),
    `true | true | cancel | ${NATIVE_MODEL_TEXT.downloading(25, '2.0 GB')}`,
  );
  assert.equal(viewLine({ state: 'installed' }), `true | false | none | ${NATIVE_MODEL_TEXT.installed}`);
  assert.equal(
    viewLine({ state: 'installed' }, true),
    `true | true | confirmDelete | ${NATIVE_MODEL_TEXT.confirmDelete}`,
  );
  assert.equal(viewLine({ state: 'removing' }), `false | true | none | ${NATIVE_MODEL_TEXT.deleting}`);
  assert.equal(
    viewLine({ state: 'partial', bytes: GB }),
    `false | false | none | ${NATIVE_MODEL_TEXT.partial('1.0 GB')}`,
  );
  assert.equal(
    viewLine({ state: 'error', detail: 'Fingerprint mismatch' }),
    'false | false | none | Fingerprint mismatch',
  );
});

test('privacy edits change only their own list and keep the rest of the latest policy', async () => {
  const added = await addHidingRule('  #new ')(policy());
  assert.deepEqual(added.pills, { local: ['#private', '#new'], cloud: ['work'], none: [] });
  assert.deepEqual(added.staticRules, policy().staticRules);
  assert.deepEqual(Object.keys(added).sort(), ['bannedWords', 'pills', 'staticRules']);

  assert.deepEqual((await addSharedRule('#open')(policy())).pills.cloud, ['work', '#open']);
  assert.deepEqual((await removeSharedRule('work')(policy())).pills.cloud, []);
  assert.deepEqual((await addBannedWord('Secret')(policy())).bannedWords, ['password', 'Secret']);
  assert.deepEqual((await addBannedWord('PASSWORD')(policy())).bannedWords, ['password']);
  assert.deepEqual((await removeBannedWord('password')(policy())).bannedWords, []);
  assert.deepEqual((await replaceStaticRules(['a'], ['b'])(policy())).staticRules, { deny: ['a'], allow: ['b'] });
});

test('the two boxes of a rule are the stored lists, and a repeated rule never gets weaker', async () => {
  const pills = { local: ['#private', 'Diary', '/a/'], cloud: [], none: ['#PRIVATE', '/A/'] };
  const both = { local: true, cloud: true };
  const cloudOnly = { local: false, cloud: true };
  const rows = Object.fromEntries(hidingRules(pills).map(({ rule, hiddenFrom }) => [rule, hiddenFrom]));
  // A tag in both lists is one row with both boxes; regular expressions differ by letter case.
  assert.deepEqual(rows, { '#PRIVATE': both, '/A/': both, '/a/': cloudOnly, Diary: cloudOnly });

  const current = { ...policy(), pills };
  assert.deepEqual((await addHidingRule('#Private')(current)).pills, pills);
  assert.deepEqual((await setHiddenFrom('Diary', both)(current)).pills, {
    ...{ local: ['#private', '/a/'], cloud: [], none: ['#PRIVATE', '/A/', 'Diary'] },
  });
  assert.deepEqual((await setHiddenFrom('#PRIVATE', cloudOnly)(current)).pills, {
    ...{ local: ['Diary', '/a/', '#PRIVATE'], cloud: [], none: ['/A/'] },
  });
  assert.deepEqual((await setHiddenFrom('#PRIVATE', { local: false, cloud: false })(current)).pills, {
    ...{ local: ['Diary', '/a/'], cloud: [], none: ['/A/'] },
  });
});

test('static rules are one trimmed rule per non-blank line', () => {
  assert.deepEqual(ruleLines('a\n\n  b  \r\nc\r\n'), ['a', 'b', 'c']);
  assert.deepEqual(ruleLines('   '), []);
});
