import assert from 'node:assert/strict';
import { test } from 'node:test';
import { allowPanelImports } from './fixtures/panel-imports.ts';

allowPanelImports();
const { PanelHost } = await import('../src/app/panel-host.ts');

const ASKED = new Error('the Orchestrator was asked to come here');

/** A host that stops right after it called for the Orchestrator, so nothing is drawn. */
function hostThatStops() {
  let asked = 0;
  const host = new PanelHost({
    doc: {} as Document,
    dependencies: () => assert.fail('no panel before the Orchestrator had its chance'),
    onCreated: () => undefined,
    onOpenHere: () => {
      asked++;
      return Promise.reject(ASKED);
    },
  });
  return { host, asked: () => asked };
}

test('a panel that opens in a window calls the Orchestrator to it first, also at start and for a card', async () => {
  const { host, asked } = hostThatStops();
  await assert.rejects(host.openHere(), ASKED);
  await assert.rejects(host.toggle(), ASKED);
  await assert.rejects(host.pin([]), ASKED);
  await assert.rejects(host.dialogRoot(), ASKED);
  assert.equal(asked(), 4);
});

test('a panel that is only built again does not take the Orchestrator back from another window', async () => {
  const { host, asked } = hostThatStops();
  // There is no page to draw in here, so it fails, but only after the point where an opening calls the Orchestrator.
  await assert.rejects(host.open(), (error) => error !== ASKED);
  assert.equal(asked(), 0);
});
