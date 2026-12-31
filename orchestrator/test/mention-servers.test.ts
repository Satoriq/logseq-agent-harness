import { MENTION_PROMPT } from '../../core/src/contracts/mode-prompts.ts';
import assert from 'node:assert/strict';
import { mkdir, mkdtemp, readFile, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test, type TestContext } from 'node:test';
import { setTimeout as sleep } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import { ClaudeAppServer } from '../src/providers/claude-cli-provider/claude-app-server.ts';
import { ClaudeCliProvider } from '../src/providers/claude-cli-provider/index.ts';
import { CodexMentions } from '../src/providers/codex-cli-provider/codex-mentions.ts';
import type { ProviderEvent, TurnRequest } from '../src/providers/provider-types.ts';
import type { PromptView } from '../../core/src/contracts/prompt-view.ts';
import { MentionServer } from '../src/providers/codex-cli-provider/mention-server.ts';

const fixture = (name: string) => fileURLToPath(new URL('./fixtures/fake-' + name + '.mjs', import.meta.url));
async function waitFor(file: string, pattern: RegExp) {
  for (let attempt = 0; attempt < 300; attempt++) {
    const text = await readFile(file, 'utf8').catch(() => '');
    if (pattern.test(text)) return text;
    await sleep(10);
  }
  throw new Error('Timed out waiting for ' + pattern);
}

test('Claude warms once, replaces each claimed process and never gives it a second question', async (t) => {
  const cwd = await mkdtemp(join(tmpdir(), 'lsai-warm-'));
  const log = join(cwd, 'claude-warm.log');
  const launch = { bin: fixture('claude'), cwd, model: 'sonnet', effort: 'low' as const, restricted: true };
  const service = new ClaudeAppServer();
  t.after(() => service.close());
  service.configure(launch);
  const ready = await waitFor(log, /ready/);
  const first = JSON.parse(ready.trim()).pid;
  service.configure(launch);
  const signal = AbortSignal.timeout(5000);
  const one = await service.ask(launch, 'first', signal);
  assert.equal(one.text, 'Answer to: first');
  assert.doesNotMatch(await readFile(log, 'utf8'), /exit/);
  const two = await service.ask(launch, 'second', signal);
  assert.equal(two.text, 'Answer to: second');
  const records = (await waitFor(log, /ready[\s\S]*ready[\s\S]*ready/))
    .trim()
    .split('\n')
    .map((line) => JSON.parse(line));
  const asked = records.filter((r) => r.event === 'asked');
  assert.equal(asked[0].pid, first);
  assert.notEqual(asked[0].pid, asked[1].pid);
  const controller = new AbortController();
  const pending = service.ask(launch, 'hang', controller.signal);
  await waitFor(log, /asked[\s\S]*asked[\s\S]*asked/);
  controller.abort();
  await assert.rejects(pending);
  await assert.rejects(service.ask(launch, 'badtool', signal));
  service.configure();
  await waitFor(log, /stop/);
  service.close();
  await assert.rejects(service.ask(launch, 'closed', signal));
});

async function codexFixture(t: TestContext, fault?: string) {
  const cwd = await mkdtemp(join(tmpdir(), 'lsai-codex-warm-'));
  const old = process.env.CODEX_HOME;
  process.env.CODEX_HOME = cwd;
  t.after(() => {
    if (old === undefined) delete process.env.CODEX_HOME;
    else process.env.CODEX_HOME = old;
  });
  await writeFile(join(cwd, 'auth.json'), '{}');
  await writeFile(join(cwd, 'config.toml'), 'synthetic = true');
  await mkdir(join(cwd, 'sessions'));
  const log = join(cwd, 'codex-warm.log');
  if (fault) await writeFile(join(cwd, fault), '');
  const server = new MentionServer({ bin: fixture('codex'), cwd, runDir: cwd, model: 'gpt-6-luna' });
  t.after(() => server.close());
  const metrics = { onText: () => {}, onUsage: () => {} };
  const ask = (q: string, signal = AbortSignal.timeout(5000)) =>
    server.ask({ question: q, effort: 'low', signal, metrics, fast: q === 'fast' });
  return { server, log, ask, cwd };
}

for (const fault of ['old-preview', 'old-turn']) {
  test('Codex refuses a prewarmed thread carrying ' + fault + ' before sending any question', async (t) => {
    const { server, log, ask } = await codexFixture(t, fault);
    assert.equal(await server.ready(), false);
    await assert.rejects(ask('must not send'));
    assert.doesNotMatch(await readFile(log, 'utf8'), /asked/);
  });
}

test('Codex rejects an ID reused after the first thread finished', async (t) => {
  const { server, cwd, ask, log } = await codexFixture(t);
  assert.equal(await ask('first'), 'first');
  assert.equal(await server.ready(), true);
  await writeFile(join(cwd, 'repeat-thread'), '');
  const second = ask('second').catch(() => null);
  assert.equal(await server.ready(), false);
  await second;
  const ids = (await readFile(log, 'utf8'))
    .split('\n')
    .filter((x) => x.startsWith('asked'))
    .map((x) => x.split(' ')[2]);
  assert.equal(new Set(ids).size, ids.length);
});

test('Codex never accepts a reply missing its turn ID', async (t) => {
  const { ask } = await codexFixture(t);
  await assert.rejects(ask('untagged'));
});

test('Codex accepts an answer that arrives together with the name of its turn', async (t) => {
  const { ask } = await codexFixture(t);
  assert.equal(await ask('at once'), 'at once');
});

test('Codex reuses one process, isolates concurrent threads, cancels and never replays after a crash', async (t) => {
  const { server, ask, log } = await codexFixture(t);
  assert.equal(await server.ready(), true);
  assert.doesNotMatch(await readFile(log, 'utf8'), /asked/);
  assert.deepEqual(await Promise.all([ask('slow'), ask('fast')]), ['slow', 'fast']);
  const controller = new AbortController();
  const pending = ask('hang', controller.signal);
  await waitFor(log, /asked[\s\S]*asked[\s\S]*asked/);
  controller.abort();
  await assert.rejects(pending);
  await waitFor(log, /turn\/interrupt/);
  assert.equal(await ask('after cancel'), 'after cancel');
  await assert.rejects(ask('crash'));
  const lines = (await readFile(log, 'utf8'))
    .trim()
    .split('\n')
    .filter((x) => x.startsWith('asked'))
    .map((line) => line.split(' '));
  assert.equal(lines.length, 5);
  assert.deepEqual(lines.map((line) => line[3]).sort(), ['default', 'default', 'default', 'default', 'priority']);
  assert.equal(new Set(lines.map((line) => line[1])).size, 1);
  assert.equal(new Set(lines.map((line) => line[2])).size, 5);
  assert.equal(server.closed, true);
});

/** The provider's side of @ai: which server gets a question, and what happens to the one before. */
async function mentionsFixture(t: TestContext, mentionPrompt?: () => Promise<string>) {
  const { server, cwd, log } = await codexFixture(t);
  server.close();
  const mentions = new CodexMentions({
    mentionPrompt,
    cwd,
    runDir: cwd,
    resolveBinary: async () => fixture('codex'),
    complete: async () => 'from the CLI',
  });
  t.after(() => mentions.close());
  const views: PromptView[] = [];
  const answer = async (text: string, model = 'gpt-6-luna') => {
    let reply = '';
    const result = await mentions.answer(mentionRequest(text, { model, views, onText: (part) => (reply += part) }));
    return result.stopReason === 'end' ? reply : result.stopReason;
  };
  const askedProcesses = async () =>
    (await readFile(log, 'utf8'))
      .split('\n')
      .filter((line) => line.startsWith('asked'))
      .map((line) => line.split(' ')[1]);
  return { mentions, answer, askedProcesses, cwd, log, views };
}

function mentionRequest(
  text: string,
  { model, views, onText }: { model: string; views: PromptView[]; onText: (part: string) => void },
): TurnRequest {
  return {
    chatId: 'chat',
    turnId: 'turn',
    mode: 'worker',
    web: false,
    messages: [{ id: 'm', role: 'user', parts: [{ type: 'text', text }], createdAt: 0 }],
    model,
    effort: 'low',
    signal: AbortSignal.timeout(5000),
    capture: (view: PromptView) => void views.push(view),
    emit: (event: ProviderEvent) => {
      if (event.type === 'text.delta') onText(event.text);
    },
  } as unknown as TurnRequest;
}

test('Codex finishes an answer when the thread for the next question fails', async (t) => {
  const { server, ask, cwd } = await codexFixture(t);
  assert.equal(await server.ready(), true);
  await writeFile(join(cwd, 'fail-next-thread'), '');
  assert.equal(await ask('slow'), 'slow');
  assert.equal(server.closed, true, 'and the failing server goes once it is idle');
  assert.equal(await ask('later'), null, 'a retired server takes no more questions');
});

test('Codex finishes an answer when another model is chosen, or @ai is switched off', async (t) => {
  const { mentions, answer, askedProcesses, log } = await mentionsFixture(t);

  for (const [index, next] of ['gpt-5.5', undefined].entries()) {
    await mentions.prepare('gpt-6-luna');
    const pending = answer('slow');
    await waitFor(log, new RegExp(`(asked[\\s\\S]*){${index + 1}}`));
    await mentions.prepare(next);
    assert.equal(await pending, 'slow');
  }

  assert.equal((await askedProcesses()).length, 2);
});

test('Codex never sends a question under the login used before', async (t) => {
  const { mentions, answer, askedProcesses, cwd } = await mentionsFixture(t);
  await mentions.prepare('gpt-6-luna');
  assert.equal(await answer('first'), 'first');
  assert.equal(await answer('second'), 'second');
  await writeFile(join(cwd, 'auth.json'), '{"account":"other"}');
  const replies = await Promise.all([answer('third'), answer('fourth')]);
  const [first, second, ...later] = await askedProcesses();
  assert.equal(first, second, 'the same login keeps its server');
  assert.ok(!later.includes(first), 'another login never reaches the old one');
  // A question that arrives during the switch may use the CLI, which reads the login itself.
  for (const [index, reply] of replies.entries()) {
    assert.ok([['third', 'fourth'][index], 'from the CLI'].includes(reply), reply);
  }
  assert.equal(await answer('fifth'), 'fifth');
  assert.ok(!(await askedProcesses()).slice(2).includes(first));
});

test('both providers show exactly what a quick reply sent', async (t) => {
  const { mentions, answer, views, cwd } = await mentionsFixture(t);
  await mentions.prepare('gpt-6-luna');
  await answer('What is 2+2?');
  const claude = new ClaudeCliProvider({ bin: fixture('claude'), cwd, restricted: true } as never);
  t.after(() => claude.closeWorker());
  await claude.runTurn(mentionRequest('What is 2+2?', { model: 'sonnet', views, onText: () => {} }));
  const sections = [
    { label: 'Provider instructions', text: MENTION_PROMPT },
    { label: 'Message and attachments', text: 'What is 2+2?' },
  ];
  assert.deepEqual(
    views,
    ['gpt-6-luna', 'sonnet'].map((model) => ({ model, resumed: false, sections, warnings: [] })),
  );
});

test('Codex replaces a warm thread when the @ai prompt changes', async (t) => {
  let prompt = 'First prompt';
  const { mentions, answer, views, cwd } = await mentionsFixture(t, async () => prompt);
  await mentions.prepare('gpt-6-luna');
  assert.equal(await answer('first'), 'first');
  prompt = 'New instructions';
  assert.equal(await answer('second'), 'second');
  assert.equal(views.at(-1)?.sections[0]?.text, prompt);
  assert.equal(await readFile(join(cwd, 'fake-mention-system.md'), 'utf8'), prompt);
});
