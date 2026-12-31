import assert from 'node:assert/strict';
import { mkdtemp, readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, test } from 'node:test';
import { createRuntime } from '../src/application/orchestrator-runtime/index.ts';
import type { Graph, Runtime } from '../src/application/orchestrator-runtime/index.ts';
import { loadOrCreateTokens } from '../src/security/token-authentication/index.ts';
import type { Tokens } from '../src/security/token-authentication/index.ts';
import {
  dataPaths,
  defaultConfig,
  ensureDataDirs,
  mergeConfig,
} from '../src/configuration/orchestrator-configuration/index.ts';
import type { DataPaths } from '../src/configuration/orchestrator-configuration/index.ts';
import { GraphReader } from '../src/graph/graph-reader/index.ts';
import { shutdown } from '../src/http/orchestrator-http-server/index.ts';
import { Policy } from '../src/policy/privacy-policy/index.ts';
import { isPlausibleApiKey } from '../src/security/keychain-secrets/index.ts';
import type { ApiKeyCheck } from '../src/providers/api-key-check.ts';
import { LogseqCli } from '../src/tools/logseq-cli/index.ts';
import { GraphGuard, readTools } from '../src/tools/graph-read-tools.ts';
import { FakeLogseq } from './fixtures/fake-graph.ts';

// An in-memory Keychain: these tests never touch the real one.
const stored = new Map<string, string>();
let failSaves = false;
// The answer of the provider, which these tests never ask for real.
let keyCheck: ApiKeyCheck = 'accepted';
const secrets = {
  has: async (name: string) => stored.has(name),
  // This fixture exercises presence and storage only. Never use fake credentials for discovery.
  get: async () => null,
  set: async (name: string, value: string) => {
    if (failSaves) return false;
    stored.set(name, value);
    return true;
  },
  remove: async (name: string) => stored.delete(name),
};

let rt: Runtime;
let paths: DataPaths;
let tokens: Tokens;
let base: string;

before(async () => {
  paths = dataPaths(await mkdtemp(join(tmpdir(), 'lsai-keys-')));
  await ensureDataDirs(paths);
  tokens = await loadOrCreateTokens(paths.tokens);
  const config = mergeConfig(defaultConfig(), { graph: 'AI Sandbox' });
  const logseq = new FakeLogseq();
  const reader = new GraphReader({ run: logseq.run, graph: 'AI Sandbox' });
  const policy = new Policy({ deny: [], allow: [] });
  const guard = new GraphGuard({ graph: 'AI Sandbox', serverList: logseq.serverList });
  const graph: Graph = {
    cli: new LogseqCli({ bin: '/bin/false', writeGraphs: [], timeoutMs: 1000, concurrency: 1 }),
    reader,
    policy,
    guard,
    tools: readTools({ reader, policy, ensureGraph: () => guard.ensureGraphOpen() }),
  };
  rt = await createRuntime({ config, paths, tokens, graph, secrets, checkApiKey: async () => keyCheck });
  base = `http://127.0.0.1:${await rt.listen(0)}`;
});

after(async () => {
  await shutdown(rt.server);
});

const keys = async (
  method: 'GET' | 'POST',
  body?: unknown,
  token = tokens.plugin,
): Promise<{ status: number; text: string; json: any }> => {
  const response = await fetch(`${base}/v1/keys`, {
    method,
    headers: { Authorization: `Bearer ${token}`, ...(body ? { 'Content-Type': 'application/json' } : {}) },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
  const text = await response.text();
  return { status: response.status, text, json: text ? JSON.parse(text) : null };
};

const providerIds = async (): Promise<string[]> => {
  const response = await fetch(`${base}/v1/providers`, { headers: { Authorization: `Bearer ${tokens.plugin}` } });
  return ((await response.json()) as { providers: { id: string }[] }).providers.map((provider) => provider.id);
};

test('the panel lists the API providers and whether each has a key, never a key itself', async () => {
  stored.set('openai', 'sk-test-already-there-123');
  const listed = await keys('GET');
  assert.equal(listed.status, 200);
  assert.deepEqual(
    listed.json.keys.map((key: any) => key.id),
    ['anthropic', 'openai', 'gemini', 'xai', 'deepseek', 'mistral', 'openrouter'],
  );
  assert.equal(listed.json.keys.find((key: any) => key.id === 'openai').set, true);
  assert.equal(listed.json.keys.find((key: any) => key.id === 'anthropic').set, false);
  assert.match(listed.json.keys[0].keysPage, /^https:\/\//);
  assert.ok(!listed.text.includes('sk-test-already-there-123'));
  stored.clear();
});

test('saving a key puts it in the Keychain, offers the provider at once, and audits without the key', async () => {
  assert.ok(!(await providerIds()).includes('anthropic'));
  const saved = await keys('POST', { provider: 'anthropic', key: '  sk-ant-api03-abcdefghijklmnop  ' });
  assert.equal(saved.status, 200);
  assert.equal(stored.get('anthropic'), 'sk-ant-api03-abcdefghijklmnop');
  assert.equal(saved.json.keys.find((key: any) => key.id === 'anthropic').set, true);
  assert.ok(!saved.text.includes('sk-ant-api03'));
  // No 30-second wait for the key cache: the provider is in the Model menu now.
  assert.ok((await providerIds()).includes('anthropic'));
  const audit = await readFile(paths.audit, 'utf8');
  assert.match(audit, /"tool":"apiKey","outcome":"saved anthropic"/);
  assert.ok(!audit.includes('sk-ant-api03'));

  const removed = await keys('POST', { provider: 'anthropic', remove: true });
  assert.equal(removed.status, 200);
  assert.equal(stored.has('anthropic'), false);
  assert.ok(!(await providerIds()).includes('anthropic'));
  assert.match(await readFile(paths.audit, 'utf8'), /"outcome":"removed anthropic"/);
});

test('bad input is refused without echoing it; only the panel token gets in', async () => {
  const spaced = await keys('POST', { provider: 'openai', key: 'two words here' });
  assert.equal(spaced.status, 400);
  assert.ok(!spaced.text.includes('two words'));
  assert.equal((await keys('POST', { provider: 'openai', key: 'short' })).status, 400);
  assert.equal((await keys('POST', { provider: 'openai', key: `sk-${'x'.repeat(600)}` })).status, 400);
  assert.equal((await keys('POST', { provider: 'not-a-provider', key: 'sk-abcdefghijk' })).status, 400);
  assert.equal((await keys('POST', { key: 'sk-abcdefghijk' })).status, 400);
  assert.equal((await keys('GET', undefined, 'x'.repeat(43))).status, 401);
  assert.equal(stored.size, 0);
  failSaves = true;
  const failed = await keys('POST', { provider: 'openai', key: 'sk-abcdefghijk' });
  failSaves = false;
  assert.equal(failed.status, 502);
  assert.match(failed.json.error ?? failed.text, /didn't save that key/);
});

test('a key the provider refuses is not saved and does not replace one that works; an unreachable provider does not block saving', async () => {
  stored.set('openai', 'sk-the-key-that-works');
  keyCheck = 'refused';
  const refused = await keys('POST', { provider: 'openai', key: 'sk-mistyped-key-123' });
  assert.equal(refused.status, 400);
  assert.match(refused.text, /refused this key/);
  assert.ok(!refused.text.includes('sk-mistyped'));
  assert.equal(stored.get('openai'), 'sk-the-key-that-works');

  keyCheck = 'unknown';
  assert.equal((await keys('POST', { provider: 'openai', key: 'sk-saved-while-offline' })).status, 200);
  assert.equal(stored.get('openai'), 'sk-saved-while-offline');
  keyCheck = 'accepted';
  stored.clear();
});

test('a plausible key is one line of visible characters, 8 to 512 long', () => {
  assert.equal(isPlausibleApiKey('sk-proj-AbC_123.xyz'), true);
  assert.equal(isPlausibleApiKey('AIzaSyD-abc_123'), true);
  assert.equal(isPlausibleApiKey('has space inside'), false);
  assert.equal(isPlausibleApiKey('line\nbreak-123456'), false);
  assert.equal(isPlausibleApiKey('1234567'), false);
  assert.equal(isPlausibleApiKey(42), false);
});
