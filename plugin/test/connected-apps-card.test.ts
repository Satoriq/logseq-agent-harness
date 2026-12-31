import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { AppConnection, ConnectedAppStatus, TunnelStatus } from '../../core/src/contracts/connected-apps.ts';
import {
  BUSY_POLL_MS,
  CONNECTED_APPS_TEXT,
  IDLE_POLL_MS,
  TUNNEL_PROBLEM_TEXT,
} from '../src/settings/connected-apps-card/connected-apps-card-constants.ts';
import {
  connectionsFailure,
  connectionView,
  needsTunnelForm,
  pollDelay,
  rowView,
} from '../src/settings/connected-apps-card/connection-view.ts';
import { pastedPart } from '../src/settings/connected-apps-card/tunnel-form.ts';

const demo: AppConnection = {
  ...{ server: 'logseq-Demo', graph: 'Demo', isOpenGraph: true, needsRepair: false, isRunning: false },
};
const tunnel: TunnelStatus = {
  ...{ state: 'connected', hasProgram: true, hasKey: true, isKeyUnencrypted: false, tunnelId: 'tunnel_1' },
};
const open = { graph: 'Demo', tunnel };
const viewOf = (change: Partial<AppConnection>) => connectionView('claude-desktop', { ...demo, ...change }, open);
const app = (id: ConnectedAppStatus['id'], ...connections: AppConnection[]): ConnectedAppStatus => ({
  ...{ id, isInstalled: true, connections },
});

test('a graph is only shown as working while the Orchestrator hears from the app', () => {
  assert.equal(viewOf({}).tone, 'waiting');
  assert.equal(viewOf({ isRunning: true }).tone, 'online');
  assert.equal(viewOf({ isRunning: true, needsRepair: true }).tone, 'offline');
  assert.match(viewOf({ isRunning: true, lastUsedAt: 0 }).text, /Last used .*19(70|69)/);
});

test('the connection of another graph is paused, even while its app is open', () => {
  const paused = viewOf({ graph: 'Notes', isOpenGraph: false, isRunning: true });
  assert.equal(paused.tone, 'off');
  assert.match(paused.text, /^Paused while this window shows "Demo"\. It answers when you open "Notes" here\./);
  assert.equal(viewOf({ isOpenGraph: false, needsRepair: true }).tone, 'offline', 'a broken one says so');
  assert.deepEqual(viewOf({ graph: null, isOpenGraph: false }), { text: CONNECTED_APPS_TEXT.old, tone: 'offline' });
});

test('a line says why its last request was refused, in place of when it was used', () => {
  const refused = (reason: string, openGraph?: string) =>
    viewOf({ lastUsedAt: 0, lastRefusal: { at: 0, reason, openGraph } as AppConnection['lastRefusal'] }).text;
  assert.match(refused('other-graph', 'Notes'), /The last request, .*, was refused: .* showed "Notes"\.$/);
  assert.doesNotMatch(refused('busy'), /Last used/);
  assert.match(refused('busy'), /took too long to answer/);
  assert.match(refused('lists-pending'), /privacy lists/);
  assert.match(refused('from-a-newer-orchestrator'), /could not check the graph/);
});

test('an app offers to connect the open graph once, and to repair what an update broke', () => {
  const notes = { ...demo, server: 'logseq-Notes', graph: 'Notes', isOpenGraph: false };
  assert.equal(rowView(app('codex'), open).connectLabel, 'Connect "Demo"');
  assert.equal(rowView(app('codex', notes), open).connectLabel, 'Connect "Demo"');
  assert.equal(rowView(app('codex', notes, demo), open).connectLabel, '');
  assert.equal(rowView(app('codex'), { ...open, graph: null }).connectLabel, '');
  assert.equal(rowView(app('codex', { ...notes, needsRepair: true }), open).canRepair, true);
  assert.equal(rowView(app('codex'), open).text, CONNECTED_APPS_TEXT.off);
});

test('ChatGPT shows what its tunnel says, a problem in words, and one graph at a time', () => {
  const view = (status: TunnelStatus) => connectionView('chatgpt', demo, { ...open, tunnel: status });
  assert.equal(view(tunnel).tone, 'online');
  assert.match(view(tunnel).text, /Last step.*logseq-Demo.*tunnel_1/, 'what is left to do in ChatGPT');
  const used = connectionView('chatgpt', { ...demo, lastUsedAt: 0 }, open);
  assert.doesNotMatch(used.text, /Last step/);
  assert.equal(view({ ...tunnel, state: 'starting' }).tone, 'waiting');
  const refused: TunnelStatus = { ...tunnel, state: 'failed', problem: 'key-refused' };
  assert.deepEqual(view(refused), { text: TUNNEL_PROBLEM_TEXT['key-refused'], tone: 'offline' });
  assert.deepEqual([needsTunnelForm(refused), needsTunnelForm(tunnel)], [true, false]);

  const row = (connection: AppConnection, status = tunnel) =>
    rowView(app('chatgpt', connection), { graph: 'Demo', tunnel: status });
  assert.equal(row(demo).connectLabel, '');
  assert.equal(row({ ...demo, graph: 'Notes', isOpenGraph: false }).connectLabel, 'Use "Demo" instead');
  assert.equal(row(demo, refused).connectLabel, 'Connect "Demo"');
});

test('a pasted id or key is known by its form, and other text is left alone', () => {
  assert.equal(pastedPart(`tunnel_${'0a'.repeat(16)}`), 'tunnelId');
  assert.equal(pastedPart('sk-proj-abc'), 'tunnelKey');
  for (const text of ['', 'tunnel_short', 'my notes']) assert.equal(pastedPart(text), null);
});

test('the card asks often only while something is about to change', () => {
  const reply = (connection: AppConnection, status = tunnel) => ({
    ...{ graph: 'Demo', tunnel: status, apps: [app('claude-desktop', connection), app('chatgpt', demo)] },
  });
  const running = { ...demo, isRunning: true };
  assert.equal(pollDelay(reply(running)), IDLE_POLL_MS);
  assert.equal(pollDelay(reply(demo)), BUSY_POLL_MS);
  assert.equal(pollDelay(reply(running, { ...tunnel, state: 'starting' })), BUSY_POLL_MS);
});

test('an older Orchestrator is told apart from one that does not answer', () => {
  assert.equal(connectionsFailure(new Error('not found')), CONNECTED_APPS_TEXT.outdatedOrchestrator);
  assert.equal(connectionsFailure(new TypeError('Failed to fetch')), CONNECTED_APPS_TEXT.offlineOrchestrator);
});
