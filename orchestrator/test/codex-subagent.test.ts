import assert from 'node:assert/strict';
import { mkdtemp, readdir, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, test } from 'node:test';
import { setTimeout as sleep } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import { isEventType } from '../../core/src/contracts/orchestrator-events.ts';
import { createRuntime } from '../src/application/orchestrator-runtime/index.ts';
import type { Graph, Runtime } from '../src/application/orchestrator-runtime/index.ts';
import type { OrchestratorEvent } from '../src/chats/chat-event-log/index.ts';
import {
  dataPaths,
  defaultConfig,
  ensureDataDirs,
  mergeConfig,
} from '../src/configuration/orchestrator-configuration/index.ts';
import type { DataPaths } from '../src/configuration/orchestrator-configuration/index.ts';
import { GraphReader } from '../src/graph/graph-reader/index.ts';
import { shutdown } from '../src/http/orchestrator-http-server/index.ts';
import { MemoryPage } from '../src/memory/memory-page/index.ts';
import { Policy } from '../src/policy/privacy-policy/index.ts';
import { DELEGATE_PROMPT } from '../src/providers/subagents.ts';
import { loadOrCreateTokens } from '../src/security/token-authentication/index.ts';
import { LogseqCli } from '../src/tools/logseq-cli/index.ts';
import { GraphGuard, readTools } from '../src/tools/graph-read-tools.ts';
import type { ToolDef } from '../src/tools/tool-contracts/index.ts';
import { FakeLogseq } from './fixtures/fake-graph.ts';

const FAKE = fileURLToPath(new URL('./fixtures/fake-codex.mjs', import.meta.url));
const MAIN_AGENT_ONLY = ['remember', 'forget', 'read_memory', 'open_page', 'open_block', 'ask_logseq_assistant'];
let rt: Runtime;
let paths: DataPaths;
let codexHome: string;

before(async () => {
  codexHome = await mkdtemp(join(tmpdir(), 'lsai-codex-home-'));
  process.env.CODEX_HOME = codexHome;
  paths = dataPaths(await mkdtemp(join(tmpdir(), 'lsai-codex-subagent-')));
  await ensureDataDirs(paths);
  const tokens = await loadOrCreateTokens(paths.tokens);
  const config = mergeConfig(defaultConfig(), { graph: 'AI Sandbox', codexBin: FAKE, logseqBin: FAKE });
  const fake = new FakeLogseq();
  const reader = new GraphReader({ run: fake.run, graph: 'AI Sandbox' });
  const policy = new Policy({ deny: [], allow: [] });
  const guard = new GraphGuard({ graph: 'AI Sandbox', serverList: fake.serverList });
  const graph: Graph = {
    cli: new LogseqCli({ bin: FAKE, writeGraphs: [], timeoutMs: 1000, concurrency: 1 }),
    reader,
    policy,
    guard,
    tools: readTools({ reader, policy, ensureGraph: () => guard.ensureGraphOpen() }),
  };
  const getPage = graph.tools.find((tool) => tool.name === 'get_page') as ToolDef;
  graph.memory = new MemoryPage({
    title: 'AI Test',
    read: (locality) => getPage.run({ title: 'AI Test', depth: 2, include_ids: true }, { locality }),
  });
  rt = await createRuntime({ config, paths, tokens, graph });
  await rt.listen(0);
});

after(async () => {
  delete process.env.CODEX_HOME;
  await rm(codexHome, { recursive: true, force: true });
  await shutdown(rt.server);
});

const fakeFile = (name: string): Promise<string> => readFile(join(paths.codexCwd, name), 'utf8');
const delegateResults = async (): Promise<string[]> => JSON.parse(await fakeFile('delegate-results.json')) as string[];

async function begin(chatId: string, text: string) {
  const events: OrchestratorEvent[] = [];
  rt.turns.eventLog(chatId).subscribe((event) => events.push(event));
  const { done } = await rt.turns.start(chatId, {
    ...{ text, providerId: 'codex', model: 'default', effort: 'auto', contextUuids: [] },
  });
  return { events, done };
}

async function turn(chatId: string, text: string): Promise<OrchestratorEvent[]> {
  const { events, done } = await begin(chatId, text);
  await done;
  return events;
}

const stopReason = (events: OrchestratorEvent[]) => events.filter(isEventType('turn.end')).at(-1)?.data.stopReason;
const subagentSteps = (events: OrchestratorEvent[]) =>
  events.filter(isEventType('tool.start')).filter((event) => event.data.name === 'subagent');
const answer = (events: OrchestratorEvent[]): string =>
  events
    .filter(isEventType('text.delta'))
    .map((event) => event.data.text)
    .join('');

test('a Codex subagent is a process of its own with our instructions and only the tools for notes', async () => {
  const chat = await rt.store.create('delegate');
  const events = await turn(chat.id, 'SECRET_OF_THE_CHAT FAKE:delegate read the page FAKE:tool FAKE:thinking');
  assert.equal(stopReason(events), 'end');

  // The subagent started last, so the fake's files are its own.
  const { tools } = JSON.parse(await fakeFile('fake-codex-mcp.json')) as { tools: string[] };
  assert.ok(tools.includes('get_page'));
  assert.deepEqual(
    tools.filter((name) => MAIN_AGENT_ONLY.includes(name)),
    [],
  );
  const system = await fakeFile('fake-codex-system.md');
  assert.ok(system.startsWith(DELEGATE_PROMPT));
  assert.doesNotMatch(system, /<memory>|You can start a subagent/);
  const prompt = await fakeFile('fake-codex-prompt.txt');
  assert.match(prompt, /read the page/);
  assert.doesNotMatch(prompt, /SECRET_OF_THE_CHAT/);
  const argv = JSON.parse(await fakeFile('fake-codex-argv.json')) as string[];
  assert.equal(argv[argv.indexOf('image_generation') - 1], '--disable');

  const [report] = await delegateResults();
  assert.match(String(report), /Apples are red/);
  assert.doesNotMatch(String(report), /secret/, 'private notes stay out of a report');
  assert.doesNotMatch(answer(events), /Apples/, 'only the main agent writes in the chat');
  assert.ok(!events.some((event) => event.type === 'thinking.delta'), 'nor does its thinking show');
  assert.equal(subagentSteps(events).length, 1);
  assert.equal(rt.mcp.sessions.size, 0);
  assert.deepEqual(await readdir(paths.run).then((names) => names.filter((name) => name.startsWith('system-'))), []);
});

test("a subagent's session goes with the chat, but the next message does not continue it", async () => {
  const chat = await rt.store.create('sessions');
  const events = await turn(chat.id, 'FAKE:delegate look around');
  const meta = await rt.store.get(chat.id);
  assert.equal(meta?.codexSessions?.length, 2);
  assert.equal(meta?.codexSession?.id, meta?.codexSessions?.[0]);
  const end = events.filter(isEventType('turn.end')).at(-1);
  assert.equal((end?.data.usage as Record<string, number> | undefined)?.input_tokens, 20, 'both are counted');
});

test('a second subagent waits for the first, and a failed one says so', async () => {
  const chat = await rt.store.create('two');
  await turn(chat.id, 'FAKE:delegate first && second');
  const results = await delegateResults();
  assert.equal(results.filter((text) => text.includes('another subagent is still working')).length, 1);
  assert.equal(results.filter((text) => text.includes('Hello from fake Codex')).length, 1);

  const events = await turn(chat.id, 'FAKE:delegate FAKE:error');
  const [failure] = await delegateResults();
  assert.match(String(failure), /The subagent failed/);
  assert.doesNotMatch(String(failure), /boom/, 'the reason is for the user only');
  assert.ok(events.filter(isEventType('notice')).some((event) => /boom/.test(event.data.message)));
  assert.equal(stopReason(events), 'end', 'the main agent can still answer');
});

test('Stop ends a running subagent too', async () => {
  const chat = await rt.store.create('stop');
  const { events, done } = await begin(chat.id, 'FAKE:delegate FAKE:hang');
  const deadline = Date.now() + 8_000;
  while (rt.mcp.sessions.size < 2 && Date.now() < deadline) await sleep(20);
  assert.equal(rt.mcp.sessions.size, 2);

  const stoppedAt = Date.now();
  rt.turns.cancel(chat.id);
  await done;
  assert.ok(Date.now() - stoppedAt < 5_000, 'without waiting for the subagent to finish');
  assert.equal(stopReason(events), 'cancelled');
  assert.equal(rt.mcp.sessions.size, 0);
});
