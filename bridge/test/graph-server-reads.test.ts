import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { test } from 'node:test';
import type { TestContext } from 'node:test';
import { PROPERTIES_QUERY } from '../../core/src/graph/graph-query.ts';
import { ednToTransit, transitToJson } from '../src/tools/logseq-cli/graph-server-codec.ts';
import { GraphServerReads } from '../src/tools/logseq-cli/graph-server-reads.ts';
import type { CliRequest, CliResult } from '../src/tools/logseq-cli/index.ts';

const TIMEOUT_MS = 2000;
const PROPERTY_ROWS = [[{ 'db/id': 1, 'db/ident': 'user.property/secret' }]];
const PROPERTIES_TRANSIT = '[[["^ ","~:db/id",1,"~:db/ident","~:user.property/secret"]]]';

const result = (rows: unknown, ok = true): CliResult => ({
  ok,
  exitCode: ok ? 0 : 1,
  json: { status: 'ok', data: { result: rows } },
  stdout: '',
  stderr: '',
  durationMs: 1,
});

test('a query and its inputs become Transit', () => {
  assert.deepEqual(ednToTransit('[:find (pull ?e [:db/id]) :where [(>= ?at 5)]]'), [
    '~:find',
    ['~#list', ['~$pull', '~$?e', ['~:db/id']]],
    '~:where',
    [['~#list', ['~$>=', '~$?at', 5]]],
  ]);
  assert.deepEqual(ednToTransit('{:a nil, :b #{true}}'), ['^ ', '~:a', null, '~:b', ['~#set', [true]]]);
  assert.deepEqual(ednToTransit('[[#uuid "00000000-0000-4000-8000-000000000001"]]'), [
    ['~u00000000-0000-4000-8000-000000000001'],
  ]);
});

test('text from a user stays text, whatever it looks like', () => {
  for (const text of ['~:block/title', '^1', '`x', '"] [:find ?secret', '#{', 'a\\b\n', 'нотатка']) {
    const [value] = ednToTransit(`[${JSON.stringify(text)}]`) as string[];
    assert.equal(transitToJson(value), text);
  }
});

test('query text that is not understood is refused, never guessed', () => {
  for (const text of [
    '[1',
    '1]',
    ']',
    '[)]',
    '[1 2)',
    '"open',
    '#inst "2026"',
    '\\a',
    '@x',
    '[1] [2]',
    '',
    '9007199254740993',
  ]) {
    assert.throws(() => ednToTransit(text), Error, text);
  }
});

test('repeated names in an answer are found again', () => {
  const answer = '[["^ ","~:block/title","~:kept","~:db/id",1],["^ ","^0","^1","^2",2],["~#list",["^1","~~x"]]]';
  assert.deepEqual(transitToJson(JSON.parse(answer)), [
    { 'block/title': 'kept', 'db/id': 1 },
    { 'block/title': 'kept', 'db/id': 2 },
    ['kept', '~x'],
  ]);
  const own = transitToJson(['^ ', '__proto__', 1]) as object;
  assert.ok(Object.hasOwn(own, '__proto__'), 'a name cannot change the object');
  for (const unknown of ['^5', '~m1', ['~#cmap', []], { a: 1 }]) assert.throws(() => transitToJson(unknown));
});

type Call = { method: string; argsTransit: string };

async function graphServer(context: TestContext, answer: (call: Call) => string | undefined) {
  const calls: Call[] = [];
  const sockets = new Set<unknown>();
  const server = createServer((request, response) => {
    sockets.add(request.socket);
    let body = '';
    request.on('data', (chunk) => (body += String(chunk)));
    request.on('end', () => {
      const call = JSON.parse(body) as Call;
      calls.push(call);
      const resultTransit = answer(call);
      if (resultTransit === 'hang') return;

      response.statusCode = resultTransit === undefined ? 400 : 200;
      response.end(JSON.stringify(resultTransit === undefined ? { ok: false } : { ok: true, resultTransit }));
    });
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  context.after(() => {
    server.closeAllConnections();
    server.close();
  });
  return { calls, sockets, port: (server.address() as AddressInfo).port };
}

const isPropertyCall = ({ argsTransit }: Call) => argsTransit.includes('logseq.property/public?');
const listOf = (...servers: object[]) => ({ status: 'ok', data: { servers } });
const row = (port: number, changes: object = {}) => ({
  graph: 'Demo',
  repo: 'logseq_db_Demo',
  host: '127.0.0.1',
  port,
  pid: 7,
  ...changes,
});
const pages: CliRequest = { command: ['query'], graph: 'Demo', options: { query: '[:find ?p]', inputs: '[[1]]' } };

function reader(now?: () => number) {
  const reads = new GraphServerReads(now);
  const commands: string[] = [];
  const read = (request: CliRequest = pages, timeoutMs = TIMEOUT_MS, rows: unknown = PROPERTY_ROWS) =>
    reads.read(request, timeoutMs, async ({ query }) => {
      commands.push(query);
      return result(rows);
    });
  return { reads, read, commands };
}

test('a server is compared with the command once, then asked over one connection', async (context) => {
  const server = await graphServer(context, (call) => (isPropertyCall(call) ? PROPERTIES_TRANSIT : '[[5]]'));
  const { reads, read, commands } = reader();
  reads.learn(listOf(row(server.port)));
  for (let index = 0; index < 3; index++) {
    assert.deepEqual((await read())?.json, { status: 'ok', data: { result: [[5]] } });
    reads.learn(listOf(row(server.port)));
  }
  assert.deepEqual(commands, [PROPERTIES_QUERY]);
  assert.equal(server.sockets.size, 1);
  assert.ok(
    server.calls.every((call) => call.method === 'thread-api/q'),
    'only the method that reads',
  );
  assert.deepEqual(JSON.parse(server.calls.at(-1)?.argsTransit ?? ''), ['logseq_db_Demo', [['~:find', '~$?p'], [1]]]);

  reads.learn(listOf(row(server.port, { pid: 8 })));
  await read();
  assert.equal(commands.length, 2, 'a restarted server is checked again');
});

test('a server with another property list is not used, and not checked at every read', async (context) => {
  const server = await graphServer(context, () => '[]');
  let now = 0;
  const { reads, read, commands } = reader(() => now);
  reads.learn(listOf(row(server.port)));
  assert.equal(await read(), null);
  assert.equal(await read(), null);
  assert.equal(commands.length, 1);
  now = 60_000;
  assert.equal(await read(), null);
  assert.equal(commands.length, 2);
  assert.equal(await reader().read(), null, 'nor one that is not known');
});

test('an empty property list proves nothing', async (context) => {
  const server = await graphServer(context, () => '[]');
  const { reads, read } = reader();
  reads.learn(listOf(row(server.port)));
  assert.equal(await read(pages, TIMEOUT_MS, []), null);
});

test('only plain queries go to the server, and only on this Mac', async (context) => {
  const server = await graphServer(context, () => PROPERTIES_TRANSIT);
  const { reads, read } = reader();
  const { port } = server;
  for (const servers of [
    [row(port, { host: 'example.com' })],
    [row(port, { repo: undefined })],
    [row(0)],
    [row(port), row(port, { pid: 9 })],
    [row(port, { graph: 'Other' })],
  ]) {
    reads.learn(listOf(...servers));
    assert.equal(await read(), null);
  }
  reads.learn(listOf(row(port)));
  assert.equal(await read({ ...pages, command: ['upsert', 'block'] }), null);
  assert.equal(await read({ ...pages, options: { name: 'saved' } }), null);
  assert.equal(await read({ ...pages, graph: null }), null);
  assert.equal(server.calls.length, 0);
});

test('a refused, unknown or missing answer leaves the read to the command, and a timeout is reported', async (context) => {
  let answer: string | undefined;
  const server = await graphServer(context, (call) => (isPropertyCall(call) ? PROPERTIES_TRANSIT : answer));
  const { reads, read } = reader();
  reads.learn(listOf(row(server.port)));
  assert.equal(await read(), null);
  answer = '["~#unknown",1]';
  assert.equal(await read(), null);
  answer = 'hang';
  const late = await read(pages, 50);
  assert.equal(late?.ok, false);
  assert.match(late?.stderr ?? '', /timed out after 50 ms/);
});
