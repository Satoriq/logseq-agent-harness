import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { PanelState } from '../../core/src/contracts/panel-state.ts';
import { LayoutSync, sharedLayoutText, withLocalTabs } from '../src/workspace/panel-sync/index.ts';
import type { Group, Tab } from '../src/workspace/tab-layout/index.ts';

const orchestratorTab = { id: 'b1', chatId: 'chat-1' };
const otherOrchestratorTab = { id: 'b2', chatId: 'chat-2' };
const localTab = { id: 'p1', chatId: 'local-1', engine: 'plugin' as const };

function group(id: string, tabs: Tab[], active: string): Group {
  return { kind: 'group' as const, id, tabs, active };
}

test('the shared layout leaves out browser-local tabs, and is null when only they are open', () => {
  const layout = group('g', [orchestratorTab, localTab], 'p1');
  assert.deepEqual(JSON.parse(sharedLayoutText(JSON.stringify(layout)) ?? 'null'), group('g', [orchestratorTab], 'b1'));
  assert.equal(sharedLayoutText(JSON.stringify(group('g', [localTab], 'p1'))), null);
  assert.equal(sharedLayoutText('not json'), null);
});

test("Logseq takes the app's tabs and keeps its own browser-local tabs, with the app's active tab", () => {
  const fromApp = JSON.stringify(group('g', [orchestratorTab, otherOrchestratorTab], 'b2'));
  const inLogseq = JSON.stringify(group('g', [orchestratorTab, localTab], 'p1'));
  assert.deepEqual(
    JSON.parse(withLocalTabs(fromApp, inLogseq)),
    group('g', [orchestratorTab, otherOrchestratorTab, localTab], 'b2'),
  );
  // Taking it back out gives the app's layout again, so applying it saves nothing new.
  assert.equal(sharedLayoutText(withLocalTabs(fromApp, inLogseq)), fromApp);
});

test("each side takes only the other side's newer layouts, once", () => {
  const sync = new LayoutSync(() => null, 'plugin');
  const state = (revision: number, by: 'plugin' | 'app'): PanelState => ({
    layout: { text: '{}', revision, by },
    preferences: {},
  });
  assert.equal(sync.newerLayout(state(1, 'plugin')), null);
  assert.deepEqual(sync.newerLayout(state(2, 'app')), state(2, 'app').layout);
  assert.equal(sync.newerLayout(state(2, 'app')), null);
  assert.equal(sync.newerLayout(state(1, 'app')), null);
  sync.stop();
});
