import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readFileSync } from 'node:fs';
import { deletePlugin } from '../src/app/terms-notice/delete-plugin.ts';
import { isTermsAccepted, saveTermsCopies } from '../src/app/terms-notice/index.ts';
import { hasAcceptedCurrentTerms, readTermsRecord, saveTermsAcceptance } from '../src/app/terms-notice/terms-record.ts';
import { TERMS_VERSION } from '../../core/src/contracts/terms.ts';
import { TERMS_RECORD_FILE } from '../src/app/terms-notice/terms-notice-constants.ts';
import type { TermsAcceptance, TermsStorage } from '../src/app/terms-notice/types.ts';

function memoryStorage(initial?: string): TermsStorage & { files: Map<string, string> } {
  const files = new Map<string, string>(initial === undefined ? [] : [[TERMS_RECORD_FILE, initial]]);
  return {
    files,
    getItem: async (key) => files.get(key),
    setItem: async (key, value) => void files.set(key, value),
    hasItem: async (key) => files.has(key),
  };
}

function acceptance(termsVersion: string): TermsAcceptance {
  return {
    termsVersion,
    noticeText: 'notice',
    disclaimerUrl: 'https://example.invalid/#disclaimer',
    acceptedAt: '2026-12-18T10:00:00.000Z',
    timeZone: 'UTC',
    pluginVersion: '0.1.0',
    panelVersion: '0.30.0',
    logseqVersion: null,
    platform: 'test',
  };
}

test('no record means the terms were not accepted', async () => {
  assert.equal(hasAcceptedCurrentTerms(await readTermsRecord(memoryStorage())), false);
});

test('an unreadable record counts as none', async () => {
  assert.equal(hasAcceptedCurrentTerms(await readTermsRecord(memoryStorage('not json'))), false);
});

test('an acceptance of the current terms is saved and counts', async () => {
  const storage = memoryStorage();
  await saveTermsAcceptance(storage, acceptance(TERMS_VERSION));
  const record = await readTermsRecord(storage);
  assert.equal(hasAcceptedCurrentTerms(record), true);
  assert.equal(record.acceptances[0]?.acceptedAt, '2026-12-18T10:00:00.000Z');
});

test('older acceptances stay, but only the current version counts', async () => {
  const storage = memoryStorage();
  await saveTermsAcceptance(storage, acceptance('2000-01-01'));
  assert.equal(hasAcceptedCurrentTerms(await readTermsRecord(storage)), false);
  await saveTermsAcceptance(storage, acceptance(TERMS_VERSION));
  const record = await readTermsRecord(storage);
  assert.deepEqual(
    record.acceptances.map((entry) => entry.termsVersion),
    ['2000-01-01', TERMS_VERSION],
  );
});

test('a storage that fails counts as not accepted', async () => {
  const failing = { ...memoryStorage(), hasItem: () => Promise.reject(new Error('no storage')) };
  assert.equal(await isTermsAccepted(failing), false);
});

test('installation registers commands but only resumes an accepted plugin', () => {
  const entry = readFileSync(new URL('../src/app/plugin-entry.ts', import.meta.url), 'utf8');
  const main = entry.slice(entry.indexOf('export async function main'), entry.indexOf('async function startApp'));
  assert.match(main, /registerCommands\(getApp\)/);
  assert.match(main, /if \(accepted\) await getApp\(\)/);
  assert.doesNotMatch(main, /waitForAcceptedTerms\(|new PluginApp/);
  const startup = entry.slice(entry.indexOf('async function startApp'));
  const gate = startup.indexOf('await waitForAcceptedTerms(');
  assert.ok(gate > 0);
  for (const start of ['useSettingsSchema(', 'new PluginApp(', 'followLogseq(', 'app.start(']) {
    assert.ok(startup.indexOf(start) > gate);
  }
});

test("deleting uses Logseq's own uninstall, and says when this Logseq has none", async () => {
  const removed: string[] = [];
  const unregister = async (id: string) => void removed.push(id);
  assert.equal(await deletePlugin({ LSPluginCore: { unregister } }, 'logseq-agent-harness'), true);
  assert.deepEqual(removed, ['logseq-agent-harness']);
  assert.equal(await deletePlugin({}, 'logseq-agent-harness'), false);
});

test('acceptance survives loss of either copy and restores the original click', async () => {
  const file = memoryStorage();
  const settings = memoryStorage();
  const click = acceptance(TERMS_VERSION);
  await saveTermsCopies(file, click, settings);
  for (const store of [file, settings]) {
    assert.deepEqual((await readTermsRecord(store)).acceptances, [click]);
    store.files.clear();
    assert.equal(await isTermsAccepted(file, settings), true);
    assert.deepEqual((await readTermsRecord(store)).acceptances, [click]);
  }
});

test('a failed store does not block the other, and two failures cannot count', async () => {
  const broken = {
    ...memoryStorage(),
    hasItem: async () => {
      throw new Error('unavailable');
    },
  };
  const backup = memoryStorage();
  await assert.rejects(saveTermsCopies(broken, acceptance(TERMS_VERSION), broken));
  await saveTermsCopies(broken, acceptance('old'), backup);
  assert.equal(await isTermsAccepted(broken, backup), false);
  await saveTermsCopies(broken, acceptance(TERMS_VERSION), backup);
  assert.equal(await isTermsAccepted(broken, backup), true);
});
