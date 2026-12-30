import assert from 'node:assert/strict';
import { test } from 'node:test';
import { allowPanelImports } from './fixtures/panel-imports.ts';

const messages: string[] = [];
Object.assign(globalThis, {
  logseq: { settings: {}, UI: { showMsg: async (text: string) => void messages.push(text) } },
});
allowPanelImports();
const { HelperAppLink } = await import('../src/app/helper-app-link.ts');
const { bridgeWindow } = await import('../src/app/logseq-host.ts');

function link(syncToBridge: () => Promise<void>) {
  let changes = 0;
  const helperApp = new HelperAppLink({
    signal: AbortSignal.abort(),
    syncToBridge,
    onChange: () => changes++,
  });
  return { helperApp, changes: () => changes };
}

test('opening the app brings the Bridge to this window, and then its graph and privacy lists', async (t) => {
  const steps: string[] = [];
  t.mock.method(bridgeWindow, 'take', async () => void steps.push('take'));
  await link(async () => void steps.push('sync')).helperApp.toggle();
  assert.deepEqual([steps, messages], [['take', 'sync'], []]);
});

test('when the Bridge can not come here, the app stays closed and Logseq says why', async (t) => {
  t.mock.method(bridgeWindow, 'take', () => Promise.reject(new Error('The Bridge is off.')));
  await link(() => assert.fail('nothing is sent')).helperApp.toggle();
  assert.deepEqual(messages.splice(0), ['The Bridge is off.']);
});

test('the panel gets its app button when the app is there, and is drawn again only for a change', () => {
  const { helperApp, changes } = link(async () => undefined);
  assert.deepEqual(helperApp.panelButton(), {});
  helperApp.setInstalled(false);
  helperApp.setInstalled(true);
  helperApp.setInstalled(true);
  assert.equal(helperApp.panelButton().appMove?.action, 'toApp');
  assert.equal(changes(), 1);
});
