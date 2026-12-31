import assert from 'node:assert/strict';
import { mkdtemp, readdir } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { adapterLine, tunnelArguments, tunnelEnvironment } from '../src/mcp/chatgpt-tunnel/index.ts';
import { isTunnelId } from '../../core/src/contracts/connected-apps.ts';
import { parseTunnelHealth } from '../src/mcp/chatgpt-tunnel/tunnel-health.ts';
import { connectClient, disconnectClient, readConnections } from '../src/mcp/client-connections/index.ts';
import { splitCommand } from './fixtures/split-command.ts';
import { clientRuntime, TEST_CONNECTION, TEST_GRAPH, tokenOf } from './fixtures/client-runtime.ts';

const TUNNEL_ID = `tunnel_${'0123456789abcdef'.repeat(2)}`;
const KEY = 'sk-test-tunnel-key';

test('only an id in the tunnel form is passed on', () => {
  assert.ok(isTunnelId(TUNNEL_ID));
  assert.ok(isTunnelId(`tunnel_ab12_${'0'.repeat(32)}`));
  for (const id of [undefined, '', 'tunnel_short', `${TUNNEL_ID} --log.http-raw-unsafe`, `--x=${TUNNEL_ID}`]) {
    assert.equal(isTunnelId(id), false, String(id));
  }
});

test('the tunnel program gets back exactly our words, whatever is in a path', () => {
  const cases = [
    ['/opt/node', '/Users/me/Logseq AI/bin/orchestrator.ts', 'mcp', 'chatgpt'],
    ['C:\\Program Files\\Logseq\\Logseq.exe', 'C:\\Users\\me\\new "x"\\orchestrator.ts', 'mcp', 'chatgpt'],
    ["/it's/$(touch x)/`y`", 'a,channel=other', 'mcp'],
  ];
  for (const words of cases) assert.deepEqual(splitCommand(adapterLine(words)), words);
});

test('the key stays out of the arguments, and variables that log requests stay out of the program', () => {
  process.env.LOG_HTTP_RAW_UNSAFE = 'true';
  try {
    const args = tunnelArguments({ tunnelId: TUNNEL_ID, adapter: ['node', 'x.ts'], statusFile: '/run/x.url' });
    assert.ok(!args.join(' ').includes(KEY));
    assert.ok(args.includes('--health.listen-addr=127.0.0.1:0'), 'its status page is for this computer only');
    const environment = tunnelEnvironment({ key: KEY, runtimeEnvironment: { ELECTRON_RUN_AS_NODE: '1' } });
    assert.equal(environment.CONTROL_PLANE_API_KEY, KEY);
    assert.equal(environment.ELECTRON_RUN_AS_NODE, '1');
    assert.equal(environment.LOG_HTTP_RAW_UNSAFE, undefined);
  } finally {
    delete process.env.LOG_HTTP_RAW_UNSAFE;
  }
});

test("the status is what OpenAI answers, not the program's own word", () => {
  const degraded = (details: unknown) => parseTunnelHealth({ status: 'degraded', details });
  assert.deepEqual(parseTunnelHealth({ status: 'ok' }), { state: 'connected' });
  assert.deepEqual(parseTunnelHealth({ status: 'unknown', state: 'polling' }), { state: 'starting' });
  assert.deepEqual(parseTunnelHealth('nonsense'), { state: 'starting' });
  assert.deepEqual(degraded({ http_status: 401 }), { state: 'failed', problem: 'key-refused' });
  assert.deepEqual(degraded({ http_status: 403 }), { state: 'failed', problem: 'no-access' });
  assert.deepEqual(degraded({ http_status: 404 }), { state: 'failed', problem: 'no-tunnel' });
  assert.deepEqual(degraded({ http_status: 500 }), { state: 'failed', problem: 'service-error' });
  assert.deepEqual(degraded({ failure_category: 'network_error' }), { state: 'failed', problem: 'offline' });
});

test('connecting ChatGPT makes only a token, and disconnecting revokes that one alone', async () => {
  const home = await mkdtemp(join(tmpdir(), 'lsai-chatgpt-'));
  const tokensFile = join(home, 'tokens.json');
  const options = { tokensFile, home, node: 'node', script: 'orchestrator.ts', graph: TEST_GRAPH };
  await connectClient('codex', options);
  assert.deepEqual((await connectClient('chatgpt', options)).files, []);
  const codex = await tokenOf(tokensFile, 'codex');
  const chatgpt = await tokenOf(tokensFile, 'chatgpt');
  assert.ok(chatgpt && chatgpt !== codex);
  assert.deepEqual((await readdir(home)).sort(), ['.codex', 'tokens.json']);

  assert.deepEqual(await disconnectClient('chatgpt', options), []);
  assert.deepEqual(
    (await readConnections(tokensFile)).map(({ client, token }) => [client, token]),
    [['codex', codex]],
  );
});

test('ChatGPT reads as a cloud app: private notes stay hidden', async () => {
  const { rt, paths, home } = await clientRuntime();
  const options = { tokensFile: paths.mcpClients, home, node: 'node', script: 'orchestrator.ts', graph: TEST_GRAPH };
  await connectClient('chatgpt', options);
  const caller = await rt.mcp.client((await tokenOf(paths.mcpClients, 'chatgpt')) ?? null);
  assert.deepEqual(caller, {
    client: 'chatgpt',
    locality: 'cloud',
    connection: TEST_CONNECTION,
    appPlaces: [TEST_GRAPH],
  });
  const params = { name: 'get_page', arguments: { title: 'AI Test' } };
  const reply = await rt.mcp.handle({ jsonrpc: '2.0', id: 1, method: 'tools/call', params }, caller);
  const text = JSON.stringify(reply.body);
  assert.match(text, /Apples are red/);
  assert.doesNotMatch(text, /secret|Local only/);
});
