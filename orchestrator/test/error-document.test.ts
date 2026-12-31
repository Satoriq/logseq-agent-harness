import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm, stat, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test, type TestContext } from 'node:test';
import { ErrorDocument } from '../src/observability/orchestrator-logger/error-document.ts';
import { startErrorDocument, log, recordFailedTurn } from '../src/observability/orchestrator-logger/index.ts';

async function directory(t: TestContext) {
  const folder = await mkdtemp(join(tmpdir(), 'lsai-errors-'));
  t.after(() => rm(folder, { recursive: true, force: true }));
  return folder;
}

test('error document includes sanitized context and failed step timings without raw metadata', async (t) => {
  const doc = startErrorDocument(await directory(t));
  log.warn('Attached context failed', {
    stage: 'ensure-graph',
    code: 'context.graph_read',
    exception: 'GraphError',
    graphCode: 'busy',
    attempt: 2,
  });
  log.warn('rejected origin', { origin: 'PRIVATE' });
  log.warn('Chat warning', { code: 'graph.retry' });
  log.warn('Codex event rejected', {
    version: '0.178.0',
    resumed: true,
    web: false,
    reason: 'Codex emitted an empty item',
  });
  recordFailedTurn({
    version: 1,
    chatId: 'PRIVATE',
    turnId: 'PRIVATE',
    provider: 'codex',
    model: 'PRIVATE',
    locality: 'cloud',
    effort: 'auto',
    startedAt: 100,
    durationMs: 250,
    outcome: 'error',
    steps: [
      {
        id: 'PRIVATE',
        kind: 'model',
        operation: 'PRIVATE',
        startedAt: 120,
        durationMs: 230,
        status: 'error',
        error: 'PRIVATE',
      },
    ],
  });
  await doc.flush();
  const text = await readFile(doc.file, 'utf8');
  assert.match(text, /context.graph_read.*ensure-graph.*attempt=2.*GraphError.*busy/);
  assert.match(text, /graph.retry/);
  assert.match(text, /resumed.*web off.*empty item/);
  assert.match(text, /Turn failed.*codex.*250 ms.*\+20 ms model error \(230 ms\)/);
  assert.doesNotMatch(text, /PRIVATE/);
});

test('serialized writes trim whole oldest entries across restarts without splitting UTF-8', async (t) => {
  const folder = await directory(t);
  const doc = new ErrorDocument(folder, 1000);
  for (let i = 0; i < 100; i++) doc.record('WARN', 'Проба ' + i);
  await doc.flush();
  const next = new ErrorDocument(folder, 1000);
  next.record('ERROR', 'last');
  await next.flush();
  const text = await readFile(next.file, 'utf8');
  assert.ok(Buffer.byteLength(text) <= 1000);
  assert.equal(text.match(/# Logseq AI error log/g)?.length, 1);
  assert.doesNotMatch(text, /Проба 0\n|�/);
  assert.match(text, /Проба 98\n- .*Проба 99\n- .*last\n$/);
  assert.ok(
    text
      .split('\n')
      .slice(4, -1)
      .every((line) => line.startsWith('- ')),
  );
});

test('default file cap trims at 50,000,000 bytes', async (t) => {
  const doc = new ErrorDocument(await directory(t));
  await writeFile(doc.file, 'oldest\n' + '- earlier event\n'.repeat(3125000));
  doc.record('ERROR', 'newest');
  await doc.flush();
  const size = (await stat(doc.file)).size;
  assert.ok(size <= 50_000_000 && size > 45_000_000);
  const text = await readFile(doc.file, 'utf8');
  assert.ok(!text.includes('oldest') && text.endsWith('newest\n'));
});

test('graph failure timeline includes worker counts, attempts and process details without CLI payloads', async (t) => {
  const { GraphDiagnostics } = await import('../src/tools/logseq-cli/diagnostics.ts');
  const { GraphGuard } = await import('../src/tools/graph-read-tools.ts');
  const { LogseqCli } = await import('../src/tools/logseq-cli/index.ts');
  const folder = await directory(t);
  const doc = startErrorDocument(folder);
  const diagnostics = new GraphDiagnostics();
  const result = {
    ok: true,
    exitCode: 0,
    durationMs: 17,
    stderr: 'PRIVATE',
    stdout: 'PRIVATE',
    json: {
      data: {
        servers: [
          { graph: 'PRIVATE', 'owner-source': 'electron' },
          { graph: 'PRIVATE', 'owner-source': 'cli' },
          { graph: 'PRIVATE', 'owner-source': 'PRIVATE' },
        ],
      },
    },
  };
  const run = { timeoutMs: 5000, attempt: 1, elapsedMs: 17 };
  diagnostics.record({ ...run, operation: 'server list', result });
  diagnostics.record({
    ...run,
    operation: 'query',
    attempt: 2,
    result: {
      ...result,
      ok: false,
      exitCode: 1,
      stderr: 'timed out PRIVATE',
      json: { error: { code: 'PRIVATE', message: 'PRIVATE' } },
    },
  });
  diagnostics.record({ ...run, operation: 'upsert block', result: { ...result, json: null } });
  diagnostics.record({ ...run, operation: 'server list', result: { ...result, json: { data: {} } } });
  const guard = new GraphGuard({
    graph: 'PRIVATE-other',
    serverList: async () => result,
    registered: async () => false,
  });
  await assert.rejects(guard.selectOpenGraph('PRIVATE-other'), /could not find/);
  const cli = new LogseqCli({ bin: join(folder, 'PRIVATE'), writeGraphs: [], timeoutMs: 5000, concurrency: 1 });
  await cli.serverList().catch(() => undefined);
  await doc.flush();
  const text = await readFile(doc.file, 'utf8');
  assert.match(
    text,
    /query · timeout · exitCode=1 durationMs=17 json=parsed timeoutMs=5000 attempt=2 graphCode=other workers=3 electron=1 cli=1 other=1/,
  );
  assert.match(text, /upsert block · missing-json .*json=invalid/);
  assert.match(text, /server list · invalid-server-list/);
  assert.match(text, /Graph discovery · selected worker absent/);
  assert.match(text, /Graph selection · graph-unavailable/);
  assert.match(text, /server list · (ENOENT|launch-error)/);
  assert.doesNotMatch(text, /PRIVATE/);
});

import { recentErrors, recordCrash, recordPanelErrors } from '../src/observability/orchestrator-logger/index.ts';
import { safeException } from '../src/observability/orchestrator-logger/graph-exception.ts';
import { readPanelError } from '../../core/src/contracts/panel-errors.ts';
import { errorReason } from '../../core/src/observability/error-reasons.ts';

test('panel errors keep fixed words and numbers, and no field lets text through', async (t) => {
  startErrorDocument(await directory(t));
  const at = Date.now() - 1000;
  const hostile = {
    ...{ at, panel: '0.30.234', source: 'send', status: 429, code: 'PRIVATE', message: 'PRIVATE', text: 'PRIVATE' },
    ...{ reason: 'PRIVATE', provider: 'PRIVATE', exception: 'PRIVATE', label: 'x\nPRIVATE', level: 'PRIVATE' },
    frames: ['index.js:3:4', '/Users/PRIVATE/index.js:1:2'],
  };
  const errors = [hostile, { ...hostile, source: 'PRIVATE' }, { ...hostile, panel: 'PRIVATE' }, null, 'PRIVATE'];
  recordPanelErrors(errors.map(readPanelError).filter((error) => error !== null));
  const text = await recentErrors();
  assert.equal(text.split('\n').length, 2);
  assert.ok(text.includes(new Date(at).toISOString()));
  assert.match(
    text,
    /\*\*ERROR\*\* · Orchestrator [\d.]+ · Panel 0\.30\.234 · send · other · HTTP 429 · at index\.js:3:4$/,
  );
  assert.doesNotMatch(text, /PRIVATE/);
});

test('a crash is on disk at once, with its place and without its text', async (t) => {
  const folder = await directory(t);
  startErrorDocument(folder);
  recordCrash('Orchestrator could not start', new TypeError('PRIVATE'));
  const text = await readFile(join(folder, 'Errors.md'), 'utf8');
  assert.match(text, /Orchestrator could not start · TypeError/);
  assert.doesNotMatch(text, /PRIVATE/);
});

test('an exception names only places in this repository', () => {
  const error = new Error('PRIVATE');
  error.stack =
    'Error: PRIVATE\n    at run (file:///Users/PRIVATE/x/orchestrator/src/http/a.ts:3:4)\n    at /PRIVATE/b.ts:1:2';
  assert.deepEqual(safeException(error), { exception: 'Error', frames: ['orchestrator/src/http/a.ts:3:4'] });
});

test('the recent part of a long log is whole entries, the newest last', async (t) => {
  const doc = new ErrorDocument(await directory(t));
  assert.equal(await doc.recent(), '');
  for (let i = 0; i < 400; i++) doc.record('WARN', `Проба ${i} ${'я'.repeat(100)}`);
  const lines = (await doc.recent()).split('\n');
  assert.ok(lines.length > 50 && lines.length <= 100);
  assert.ok(lines.every((line) => line.startsWith('- ') && !line.includes('\uFFFD')));
  assert.match(lines.at(-1)!, /Проба 399 /);
});

test('a reason is a fixed word', () => {
  assert.equal(errorReason('HTTP 429 for "PRIVATE"'), 'rate-limit');
  assert.equal(errorReason('Request timed out after 10 ms'), 'timeout');
  assert.equal(errorReason('PRIVATE'), 'other');
});
