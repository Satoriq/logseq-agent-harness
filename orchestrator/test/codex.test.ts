import { PAUSED_FEATURES } from '../../core/src/contracts/paused-features.ts';
import { KRAKEN_SEARCH } from '../../core/src/contracts/search-settings.ts';
import { Settings } from '../src/configuration/orchestrator-settings/index.ts';
import { codexItemKind } from '../src/providers/codex-cli-provider/codex-protocol.ts';
import assert from 'node:assert/strict';
import { isEventType } from '../../core/src/contracts/orchestrator-events.ts';
import fsPromises, { access, mkdir, mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { syncBuiltinESMExports } from 'node:module';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { randomBytes, randomUUID } from 'node:crypto';
import { zstdCompressSync } from 'node:zlib';
import { after, before, mock, test } from 'node:test';
import { setTimeout as sleep } from 'node:timers/promises';
import { createRuntime } from '../src/application/orchestrator-runtime/index.ts';
import type { Graph, Runtime } from '../src/application/orchestrator-runtime/index.ts';
import { loadOrCreateTokens } from '../src/security/token-authentication/index.ts';
import type { Tokens } from '../src/security/token-authentication/index.ts';
import { codexArgs, modelsFromCatalog } from '../src/providers/codex-cli-provider/index.ts';
import {
  dataPaths,
  defaultConfig,
  ensureDataDirs,
  mergeConfig,
} from '../src/configuration/orchestrator-configuration/index.ts';
import type { DataPaths } from '../src/configuration/orchestrator-configuration/index.ts';
import type { OrchestratorEvent } from '../src/chats/chat-event-log/index.ts';
import { GraphReader } from '../src/graph/graph-reader/index.ts';
import { shutdown } from '../src/http/orchestrator-http-server/index.ts';
import { MemoryPage } from '../src/memory/memory-page/index.ts';
import { Policy } from '../src/policy/privacy-policy/index.ts';
import { LogseqCli } from '../src/tools/logseq-cli/index.ts';
import { GraphGuard, readTools } from '../src/tools/graph-read-tools.ts';
import type { ToolDef } from '../src/tools/tool-contracts/index.ts';
import { FakeLogseq } from './fixtures/fake-graph.ts';

/** They come back with the raw graph tools. */
const RAW_TOOLS = { skip: PAUSED_FEATURES.rawGraphTools };
const FAKE = fileURLToPath(new URL('./fixtures/fake-codex.mjs', import.meta.url));
let rt: Runtime;
let paths: DataPaths;
let tokens: Tokens;
let codexHome: string;

before(async () => {
  // Codex's folder, in a place the test owns.
  codexHome = await mkdtemp(join(tmpdir(), 'lsai-codex-home-'));
  process.env.CODEX_HOME = codexHome;
  paths = dataPaths(await mkdtemp(join(tmpdir(), 'lsai-codex-')));
  await ensureDataDirs(paths);
  tokens = await loadOrCreateTokens(paths.tokens);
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
  process.env.OPENAI_API_KEY = 'sk-should-never-reach-codex';
  rt = await createRuntime({ config, paths, tokens, graph });
  await rt.listen(0);
});

after(async () => {
  delete process.env.OPENAI_API_KEY;
  delete process.env.CODEX_HOME;
  await rm(codexHome, { recursive: true, force: true });
  await shutdown(rt.server);
});

async function turn(chatId: string, text: string, context: string[] = [], web = false): Promise<OrchestratorEvent[]> {
  const events: OrchestratorEvent[] = [];
  const off = rt.turns.eventLog(chatId).subscribe((event) => events.push(event));
  const { done } = await rt.turns.start(chatId, {
    text,
    providerId: 'codex',
    model: 'default',
    effort: 'medium',
    contextUuids: context,
    ...(web ? { web: true } : {}),
  });
  await done;
  off();
  return events;
}

const textOf = (events: OrchestratorEvent[]): string =>
  events
    .filter((event) => event.type === 'text.delta')
    .map((event) => String(event.data.text))
    .join('');
const fakeFile = (name: string): Promise<string> => readFile(join(paths.codexCwd, name), 'utf8');
const SYSTEM_PROMPT_OPTION = 'model_instructions_file=';
/** Each turn has its own file name. */
const withoutSystemPromptPath = (argv: string[]): string[] =>
  argv.map((value) => (value.startsWith(SYSTEM_PROMPT_OPTION) ? SYSTEM_PROMPT_OPTION : value));
const configValue = (argv: string[], prefix: string): string | undefined =>
  argv
    .filter((_value, index) => argv[index - 1] === '-c' || argv[index - 1] === '--config')
    .find((value) => value.startsWith(prefix));

test('Codex runs as a filtered cloud turn with only the orchestrator MCP tools', async () => {
  const chat = await rt.store.create('codex');
  const events = await turn(chat.id, 'hello FAKE:tool FAKE:thinking');
  const text = textOf(events);
  assert.match(text, /Hello from fake Codex/);
  assert.match(text, /tools=18/);
  assert.match(text, /Apples are red/);
  assert.ok(!text.includes('secret'), 'private notes never reach a cloud Codex turn');
  assert.ok(events.some((event) => event.type === 'thinking.delta' && String(event.data.text).includes('inspect')));
  assert.ok(
    events.some((event) => event.type === 'tool.start' && event.data.name === 'get_page'),
    'the MCP runner supplies the step',
  );
  assert.ok(events.some((event) => event.type === 'tool.end' && event.data.ok === true));
  assert.equal(events.filter(isEventType('turn.end')).at(-1)?.data.stopReason, 'end');

  const argv = JSON.parse(await fakeFile('fake-codex-argv.json')) as string[];
  for (const value of ['exec', '--json', '--ignore-user-config', '--ignore-rules', '--skip-git-repo-check']) {
    assert.ok(argv.includes(value), value);
  }
  assert.ok(!argv.includes('--approve-for-me'));
  assert.equal(configValue(argv, 'default_permissions='), 'default_permissions="logseq"');
  assert.match(String(configValue(argv, 'permissions.logseq.filesystem=')), /":root"="deny"/);
  assert.equal(configValue(argv, 'permissions.logseq.network.enabled='), 'permissions.logseq.network.enabled=false');
  for (const feature of ['shell_tool', 'view_image', 'browser_use', 'computer_use']) {
    assert.equal(argv[argv.indexOf(feature) - 1], '--disable', feature);
  }
  assert.equal(configValue(argv, 'features.multi_agent_v2='), 'features.multi_agent_v2=false');
  assert.equal(configValue(argv, 'features.multi_agent='), 'features.multi_agent=false');
  assert.equal(configValue(argv, 'agents.enabled='), 'agents.enabled=false');
  assert.match(String(configValue(argv, 'mcp_servers.lsq.enabled_tools=')), /ask_logseq_assistant/);
  assert.equal(configValue(argv, 'mcp_servers.lsq.tool_timeout_sec='), 'mcp_servers.lsq.tool_timeout_sec=3600');
  assert.equal(argv[argv.indexOf('image_generation') - 1], '--enable');
  assert.ok(!argv.includes('--dangerously-bypass-approvals-and-sandbox'));
  assert.ok(!argv.includes('--model'), "the default model stays the user's current Codex CLI model");
  assert.match(String(configValue(argv, 'mcp_servers.lsq.url=')), /127\.0\.0\.1.*\/mcp/);
  assert.match(String(configValue(argv, 'mcp_servers.lsq.enabled_tools=')), /get_page/);
  assert.match(String(configValue(argv, 'mcp_servers.lsq.enabled_tools=')), /list_yesterday_blocks/);
  assert.match(String(configValue(argv, 'web_search=')), /disabled/);
  assert.match(String(configValue(argv, 'model_reasoning_effort=')), /medium/);
  assert.match(String(configValue(argv, 'model_reasoning_summary=')), /auto/);
  const mcp = JSON.parse(await fakeFile('fake-codex-mcp.json')) as { token: string };
  assert.ok(!argv.join(' ').includes(mcp.token), 'the MCP token is never put on the command line');

  const env = JSON.parse(await fakeFile('fake-codex-env.json')) as string[];
  assert.ok(!env.includes('OPENAI_API_KEY'), 'an API key in the orchestrator environment never reaches Codex');
  assert.ok(env.includes('LOGSEQ_AI_MCP_TOKEN'), 'only the per-turn MCP token is given to Codex');
  assert.equal(rt.mcp.sessions.size, 0, 'the MCP token is revoked once the turn ends');
  const prompt = await fakeFile('fake-codex-prompt.txt');
  const systemPrompt = await fakeFile('fake-codex-system.md');
  assert.match(systemPrompt, /personal assistant/, "the orchestrator's system prompt replaces Codex's own");
  assert.match(systemPrompt, /<memory>/);
  assert.match(systemPrompt, /Use only the Logseq MCP tools/);
  assert.doesNotMatch(prompt, /personal assistant|<memory>/, 'and is not repeated in the message');
  assert.ok(!`${systemPrompt}${prompt}`.includes('secret'));
  const systemPromptFile = JSON.parse(
    String(configValue(argv, SYSTEM_PROMPT_OPTION)?.slice(SYSTEM_PROMPT_OPTION.length)),
  );
  await assert.rejects(access(systemPromptFile), 'its file is removed when the turn settles');
  assert.ok(!argv.includes('resume'), 'the first message starts a session');
  assert.equal((await rt.store.get(chat.id))?.codexSession?.model, 'default', 'the next one can continue it');
});

test('Codex reports late search terms on the original action without auditing them', async () => {
  const chat = await rt.store.create('codex late query');
  const events = await turn(chat.id, 'FAKE:web-late', [], true);
  const end = events.filter(isEventType('tool.end')).find(({ data }) => data.callId === 'late');
  assert.equal(end?.data.label, 'searching the web: "valve diagram", "gripper force"');
  assert.doesNotMatch(await readFile(paths.audit, 'utf8'), /valve diagram|gripper force/);
});

test('Codex runs native web search only while the globe is on', async () => {
  const chat = await rt.store.create('codex web');
  const events = await turn(chat.id, 'FAKE:web', [], true);
  const search = events.filter(isEventType('tool.start')).find(({ data }) => data.name === 'web_search');
  assert.equal(search?.data.label, 'searching the web: "Logseq news"');
  assert.ok(
    events.some((event) => event.type === 'tool.end' && event.data.callId === 'web-1' && event.data.ok === true),
  );
  const argv = JSON.parse(await fakeFile('fake-codex-argv.json')) as string[];
  assert.match(String(configValue(argv, 'web_search=')), /live/);
  const prompt = await fakeFile('fake-codex-prompt.txt');
  assert.match(prompt, /Web search: on/);
});

test('a wrapped page lookup requires this turn’s authenticated MCP tool, independent of web search', async () => {
  for (const web of [false, true]) {
    const chat = await rt.store.create('wrapped page');
    const events = await turn(chat.id, 'FAKE:bare FAKE:tool-envelope', [], web);
    assert.equal(events.filter(isEventType('turn.end')).at(-1)?.data.stopReason, 'end');
    assert.match(textOf(events), /Apples are red/);
    assert.match(await fakeFile('fake-codex-system.md'), /tools.mcp__lsq__get_page/);
  }
});

test('Codex permits standalone computation and respects the web setting', async () => {
  for (const [text, web, expected] of [
    ['FAKE:wrapped', true, 'end'],
    ['FAKE:wrapped', false, 'error'],
    ['FAKE:bare', true, 'end'],
    ['FAKE:bare', false, 'end'],
  ] as const) {
    const chat = await rt.store.create('wrapped search');
    const events = await turn(chat.id, text, [], web);
    assert.equal(events.filter(isEventType('turn.end')).at(-1)?.data.stopReason, expected);
    if (expected === 'end') assert.equal(events.filter(isEventType('tool.start')).length, text === 'FAKE:bare' ? 0 : 1);
  }
});

function samplePdf(): string {
  const objects = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R 4 0 R] /Count 2 >>',
    ...[6, 7].map(
      (id) =>
        `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 300 200] /Resources << /Font << /F1 5 0 R >> >> /Contents ${id} 0 R >>`,
    ),
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
    ...['Cover', 'Resume example'].map((text) => {
      const content = `BT /F1 16 Tf 10 100 Td (${text}) Tj ET`;
      return `<< /Length ${content.length} >>\nstream\n${content}\nendstream`;
    }),
  ];
  let body = '%PDF-1.4\n';
  const offsets = objects.map((obj, i) => {
    const offset = body.length;
    body += `${i + 1} 0 obj\n${obj}\nendobj\n`;
    return String(offset).padStart(10, '0') + ' 00000 n \n';
  });
  return Buffer.from(
    body +
      `xref\n0 8\n0000000000 65535 f \n${offsets.join('')}trailer\n<< /Size 8 /Root 1 0 R >>\nstartxref\n${body.length}\n%%EOF`,
  ).toString('base64');
}

test('Codex PDF tools read only attached documents and return requested pages via MCP', async () => {
  const chat = await rt.store.create('codex pdf');
  const pdf = { type: 'pdf' as const, name: 'example.pdf', data: samplePdf() };
  const { done } = await rt.turns.start(chat.id, {
    text: 'FAKE:tool FAKE:pdf',
    attachments: [pdf],
    providerId: 'codex',
    model: 'default',
    effort: 'auto',
    contextUuids: [],
  });
  await done;
  const results = JSON.parse(await fakeFile('pdf-results.json'));
  assert.match(results[0].content[0].text, /Pages: 2/);
  assert.match(results[1].content[0].text, /Resume example/);
  assert.doesNotMatch(results[1].content[0].text, /Cover/);
  assert.match(results[2].content[0].text, /Page 2: Resume/);
  assert.equal(results[3].content[1].mimeType, 'image/png');
  assert.match(results[3].content[1].data, /^iVBOR/);
  for (const result of results.slice(4)) assert.equal(result.isError, true);
  assert.deepEqual((await rt.store.messages(chat.id))[0]?.parts.at(-1), pdf);
  assert.ok(!(await fakeFile('fake-codex-argv.json')).includes('--image'));
  assert.equal(rt.mcp.sessions.size, 0);
});

test('Codex receives deliberate images as short-lived local files', async () => {
  const chat = await rt.store.create('codex image');
  const image = {
    type: 'image' as const,
    name: 'pixel.png',
    mediaType: 'image/png' as const,
    data: 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVQIHWP4z8DwHwAFgAI/ScL6ZwAAAABJRU5ErkJggg==',
  };
  const { done } = await rt.turns.start(chat.id, {
    text: 'Describe this.',
    attachments: [image],
    providerId: 'codex',
    model: 'default',
    effort: 'auto',
    contextUuids: [],
  });
  await done;
  const argv = JSON.parse(await fakeFile('fake-codex-argv.json')) as string[];
  const at = argv.indexOf('--image');
  assert.ok(at !== -1, 'Codex gets its documented image flag');
  const path = argv[at + 1] as string;
  assert.match(path, /\/run\/image-[0-9a-f-]+-0\.png$/);
  assert.equal(
    await access(path).then(
      () => true,
      () => false,
    ),
    false,
    'the temporary image is removed when the turn settles',
  );
  const stored = await rt.store.messages(chat.id);
  assert.deepEqual(stored[0]?.parts.at(-1), image, 'the attachment is part of the chat and deletes with it');
});

test('Codex rejects an unexpected built-in tool before it can become an orchestrator capability', async () => {
  const chat = await rt.store.create('bad-tool');
  const started = Date.now();
  const events = await turn(chat.id, 'FAKE:badtool');
  assert.ok(Date.now() - started < 8_000, 'the child is stopped rather than waiting');
  assert.match(String(events.find((event) => event.type === 'error')?.data.message), /unexpected built-in item/);
  assert.equal(events.filter(isEventType('turn.end')).at(-1)?.data.stopReason, 'error');
});

test('stopping the first Codex turn preserves the accepted message and thread', async () => {
  const chat = await rt.store.create('cancel');
  const events: OrchestratorEvent[] = [];
  rt.turns.eventLog(chat.id).subscribe((event) => events.push(event));
  const { done } = await rt.turns.start(chat.id, {
    text: 'FAKE:hang',
    providerId: 'codex',
    model: 'default',
    effort: 'auto',
    contextUuids: [],
  });
  const deadline = Date.now() + 5000;
  while (!(await sessionOf(chat.id))?.turnId && Date.now() < deadline) {
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
  const session = await sessionOf(chat.id);
  assert.ok(session?.turnId);
  assert.equal(rt.turns.cancel(chat.id), true);
  await done;
  assert.equal(events.filter(isEventType('turn.end')).at(-1)?.data.stopReason, 'cancelled');
  assert.match(textOf(await turn(chat.id, 'continue')), /Hello from fake Codex/);
  assert.deepEqual((await lastArgv()).slice(-3), ['resume', session.id, '-']);
  assert.doesNotMatch(await lastPrompt(), /FAKE:hang/);
});

test('Codex compacts at 500k without a choice, and Auto leaves it to the model', async () => {
  const chat = await rt.store.create('codex-compact-default');
  const limit = async () => configValue(await lastArgv(), 'model_auto_compact_token_limit=');
  await turn(chat.id, 'hello');
  assert.equal(await limit(), 'model_auto_compact_token_limit=500000');
  const { done } = await rt.turns.start(chat.id, {
    text: 'hello again',
    providerId: 'codex',
    model: 'default',
    effort: 'auto',
    contextUuids: [],
    options: { compact: 'auto' },
  });
  await done;
  assert.equal(await limit(), undefined);
});

test('Codex arguments constrain MCP and avoid unsupported model aliases', () => {
  const args = codexArgs({
    orchestratorUrl: 'http://127.0.0.1:47615',
    allowedTools: ['get_page'],
    model: 'default',
    effort: 'auto',
    compact: '500k',
    web: true,
    systemPromptFile: '/private/tmp/system.md',
  });
  assert.ok(args.includes('model_auto_compact_token_limit=500000'));
  assert.ok(args.includes('--disable') && args.includes('shell_tool'));
  assert.equal(configValue(args, 'approval_policy='), 'approval_policy="never"');
  assert.ok(!args.includes('--approve-for-me'));
  assert.ok(!args.includes('--dangerously-bypass-approvals-and-sandbox'));
  assert.ok(!args.includes('--model'));
  assert.match(String(configValue(args, 'web_search=')), /live/);
  assert.ok(
    args.some((arg) => arg.includes('bearer_token_env_var')),
    'the argument names an environment variable, never the token value',
  );
  const withImage = codexArgs({
    orchestratorUrl: 'http://127.0.0.1:47615',
    allowedTools: [],
    model: 'default',
    effort: 'auto',
    web: false,
    systemPromptFile: '/private/tmp/system.md',
    imagePaths: ['/private/tmp/pixel.png'],
  });
  assert.deepEqual(withImage.slice(withImage.indexOf('--image'), withImage.indexOf('--image') + 2), [
    '--image',
    '/private/tmp/pixel.png',
  ]);
});

test('Codex catalog offers only listed models and their supported effort levels', async () => {
  const models = await rt.turns
    .providers()
    .find((provider) => provider.id === 'codex')
    ?.models();
  assert.deepEqual(
    models?.map((model) => model.id),
    ['default', 'gpt-6-luna', 'gpt-5.5'],
  );
  assert.deepEqual(models?.find((model) => model.id === 'gpt-6-luna')?.efforts, [
    'auto',
    'low',
    'medium',
    'high',
    'xhigh',
    'max',
  ]);
  assert.deepEqual(models?.find((model) => model.id === 'gpt-5.5')?.efforts, ['auto', 'off', 'low', 'high', 'ultra']);
  assert.ok(!models?.some((model) => model.id === 'hidden-model'));
});

test('Codex turns map Off to the CLI none setting and keep Ultra intact', () => {
  const off = codexArgs({
    orchestratorUrl: 'http://127.0.0.1:47615',
    allowedTools: [],
    model: 'gpt-5.5',
    effort: 'off',
    web: false,
    systemPromptFile: '/private/tmp/system.md',
  });
  const ultra = codexArgs({
    orchestratorUrl: 'http://127.0.0.1:47615',
    allowedTools: [],
    model: 'gpt-5.5',
    effort: 'ultra',
    web: false,
    systemPromptFile: '/private/tmp/system.md',
  });
  assert.match(String(configValue(off, 'model_reasoning_effort=')), /none/);
  assert.match(String(configValue(ultra, 'model_reasoning_effort=')), /ultra/);
  assert.ok(ultra.includes('--model') && ultra.includes('gpt-5.5'));
});

test('Codex catalog parsing falls back safely on malformed data', () => {
  assert.deepEqual(modelsFromCatalog('not json'), []);
  assert.deepEqual(modelsFromCatalog('{"models":[{"slug":"bad model","visibility":"list"}]}'), []);
});

const APPLES = 'a558ac4e-ae05-43f3-af22-f167c5f56975';
const APPLES_CONTEXT = /<context>[\s\S]*Apples are red[\s\S]*<\/context>/;
const lastArgv = async (): Promise<string[]> => JSON.parse(await fakeFile('fake-codex-argv.json')) as string[];
const lastPrompt = (): Promise<string> => fakeFile('fake-codex-prompt.txt');
const sessionOf = async (chatId: string) => (await rt.store.get(chatId))?.codexSession;
const sessionFiles = async (): Promise<string[]> =>
  (await readdir(join(codexHome, 'sessions'), { recursive: true })).filter((name) => name.endsWith('.jsonl'));
const hasSessionFile = async (id: string): Promise<boolean> => (await sessionFiles()).some((name) => name.includes(id));

/** A file in Codex's folder that a fake turn didn't write. */
async function writeSession(meta: { id: string; session_id: string; cwd: string }): Promise<void> {
  const folder = join(codexHome, 'sessions', '2026', '12', '16');
  await mkdir(folder, { recursive: true });
  const line = JSON.stringify({ type: 'session_meta', payload: meta });
  await writeFile(join(folder, `rollout-2026-12-16T00-00-00-${meta.id}.jsonl`), `${line}\n`);
}

test('the next Codex message resumes the session with the same restrictions and only what is new', async () => {
  const chat = await rt.store.create('codex-resume');
  await turn(chat.id, 'first question', [APPLES]);
  assert.match(await lastPrompt(), APPLES_CONTEXT);
  const first = await lastArgv();
  const session = await sessionOf(chat.id);
  assert.ok(session);

  const events = await turn(chat.id, 'follow-up', [APPLES]);
  const argv = await lastArgv();
  assert.deepEqual(
    withoutSystemPromptPath(argv),
    [...withoutSystemPromptPath(first), 'resume', session.id, '-'],
    'every restriction stands before `resume`',
  );
  const prompt = await lastPrompt();
  assert.match(await fakeFile('fake-codex-system.md'), /personal assistant/, 'a resumed session gets it too');
  assert.ok(!prompt.includes('first question'), 'the session already holds the earlier messages');
  assert.doesNotMatch(prompt, APPLES_CONTEXT, 'nor is an unchanged page sent twice');
  assert.equal((await sessionOf(chat.id))?.id, session.id);
  assert.deepEqual(
    events.filter(isEventType('turn.end')).at(-1)?.data.usage,
    { input_tokens: 10, cached_input_tokens: 2, output_tokens: 5 },
    'tokens are counted for this message, not for the whole session',
  );
});

test('a resumed Codex session gets what you wrote to another model only after you share it', async () => {
  const chat = await rt.store.create('codex-between');
  await turn(chat.id, 'for codex');
  await rt.store.append(chat.id, {
    role: 'user',
    parts: [{ type: 'text', text: 'for claude' }],
    meta: { provider: 'claude', locality: 'cloud' },
  });
  await rt.store.append(chat.id, {
    role: 'assistant',
    parts: [{ type: 'text', text: 'claude answered' }],
    meta: { provider: 'claude', locality: 'cloud' },
  });
  await turn(chat.id, 'back to codex');
  assert.ok((await lastArgv()).includes('resume'));
  assert.doesNotMatch(await lastPrompt(), /for claude|claude answered/);

  await rt.turns.share(chat.id, 'codex', true);
  await turn(chat.id, 'now with everything');
  assert.ok(!(await lastArgv()).includes('resume'), 'a new session, as the old one never heard it');
  assert.match(await lastPrompt(), /User: for codex[\s\S]*User: for claude[\s\S]*Assistant: claude answered/);
});

test('switching Codex models and returning to Automatic continues the same thread', async () => {
  const chat = await rt.store.create('codex-new');
  await turn(chat.id, 'first question', [APPLES]);
  const session = await sessionOf(chat.id);
  assert.ok(session);
  const { done } = await rt.turns.start(chat.id, {
    text: 'second question',
    providerId: 'codex',
    model: 'gpt-5.5',
    effort: 'auto',
    contextUuids: [APPLES],
  });
  await done;
  assert.deepEqual((await lastArgv()).slice(-5), ['--model', 'gpt-5.5', 'resume', session.id, '-']);
  assert.doesNotMatch(await lastPrompt(), /User: first question/);
  assert.equal((await sessionOf(chat.id))?.model, 'gpt-5.5');
  await turn(chat.id, 'back to Automatic');
  assert.deepEqual((await lastArgv()).slice(-3), ['resume', session.id, '-']);
  assert.equal((await sessionOf(chat.id))?.model, 'default');
  assert.deepEqual((await rt.store.get(chat.id))?.codexSessions, [session.id]);
});

test('a temporary resume error preserves the thread and the undelivered question', async () => {
  const chat = await rt.store.create('codex-busy');
  await turn(chat.id, 'already delivered');
  const session = await sessionOf(chat.id);
  assert.ok(session);
  const busy = join(codexHome, 'resume-busy');
  await writeFile(busy, '');
  try {
    const events = await turn(chat.id, 'pending question');
    assert.equal(events.filter(isEventType('turn.end')).at(-1)?.data.stopReason, 'error');
    assert.deepEqual(await sessionOf(chat.id), session);
  } finally {
    await rm(busy);
  }

  await turn(chat.id, 'try again');
  assert.deepEqual((await lastArgv()).slice(-3), ['resume', session.id, '-']);
  assert.match(await lastPrompt(), /pending question/);
  assert.doesNotMatch(await lastPrompt(), /already delivered/);
});

test('a Codex session that is gone is replaced without losing the message', async () => {
  const chat = await rt.store.create('codex-gone');
  await turn(chat.id, 'first question', [APPLES]);
  const gone = (await sessionOf(chat.id))?.id as string;
  const file = (await sessionFiles()).find((name) => name.includes(gone)) as string;
  await rm(join(codexHome, 'sessions', file));

  const events = await turn(chat.id, 'second question', [APPLES]);
  assert.match(textOf(events), /Hello from fake Codex/);
  assert.equal(events.filter(isEventType('turn.end')).at(-1)?.data.stopReason, 'end');
  assert.match(await lastPrompt(), /User: first question/);
  assert.match(await lastPrompt(), APPLES_CONTEXT);
  assert.notEqual((await sessionOf(chat.id))?.id, gone);
});

test(
  'manual Codex compaction resumes only the saved thread and requires a completed compaction',
  { skip: process.platform === 'win32' },
  async () => {
    const chat = await rt.store.create('manual-compact');
    const compact = () => rt.turns.compact(chat.id, 'codex', 'default');
    await assert.rejects(compact(), /Send a message/);
    await turn(chat.id, 'first', [APPLES]);
    const previous = (await rt.store.get(chat.id))?.codexSession;
    assert.ok(previous);
    const auth = join(codexHome, 'auth.json');
    const incomplete = join(codexHome, 'sessions', '2026', '12', '16', 'incomplete');
    await writeFile(auth, '{}');
    try {
      await writeFile(incomplete, '');
      await assert.rejects(compact(), /did not confirm/);
      await rm(incomplete);
      assert.deepEqual(await compact(), {});
      assert.deepEqual((await rt.store.get(chat.id))?.codexSession, previous);
    } finally {
      await rm(auth);
      await rm(incomplete, { force: true });
    }
    await turn(chat.id, 'after compaction', [APPLES]);
    assert.match(await lastPrompt(), APPLES_CONTEXT);
    assert.ok((await lastArgv()).includes(previous.id));
  },
);

test('attached pages are sent again once Codex has compressed its session', async () => {
  const chat = await rt.store.create('codex-compact');
  await turn(chat.id, 'first FAKE:compact', [APPLES]);
  await turn(chat.id, 'follow-up', [APPLES]);
  assert.ok((await lastArgv()).includes('resume'));
  assert.match(await lastPrompt(), APPLES_CONTEXT);
  await turn(chat.id, 'another', [APPLES]);
  assert.doesNotMatch(await lastPrompt(), APPLES_CONTEXT, 'an older compression does not count again');
});

test("a Codex warning doesn't stop the reply", async () => {
  const chat = await rt.store.create('codex-warning');
  const events = await turn(chat.id, 'FAKE:warning');
  assert.equal(events.filter(isEventType('turn.end')).at(-1)?.data.stopReason, 'end');
});

test("deleting a chat deletes its Codex sessions, and never the user's own", async () => {
  const keep = await rt.store.create('codex-keep');
  await turn(keep.id, 'hello');
  const kept = (await sessionOf(keep.id))?.id as string;
  const chat = await rt.store.create('codex-delete');
  await turn(chat.id, 'hello');
  const last = (await sessionOf(chat.id))?.id as string;
  const failedChat = await rt.store.create('codex-failed');
  await turn(failedChat.id, 'FAKE:error');
  const failed = (await rt.store.get(failedChat.id))?.codexSessions?.[0] as string;
  assert.ok(await hasSessionFile(failed));
  assert.equal((await sessionOf(failedChat.id))?.id, failed);
  assert.match(textOf(await turn(failedChat.id, 'recover')), /Hello from fake Codex/);
  assert.deepEqual((await lastArgv()).slice(-3), ['resume', failed, '-']);
  assert.doesNotMatch(await lastPrompt(), /FAKE:error/);

  const reviewer = randomUUID();
  await writeSession({ id: reviewer, session_id: last, cwd: paths.codexCwd });
  const own = randomUUID();
  await writeSession({ id: own, session_id: own, cwd: '/Users/someone/project' });
  await writeFile(join(codexHome, 'sessions', 'broken.jsonl'), 'not json');

  await rt.turns.deleteChat(chat.id);
  assert.ok(await hasSessionFile(failed), 'its own chat is still there');
  await rt.turns.deleteChat(failedChat.id);
  for (const id of [failed, last, reviewer]) assert.equal(await hasSessionFile(id), false);
  for (const id of [kept, own, 'broken']) assert.equal(await hasSessionFile(id), true);
  const deleted = await readFile(join(codexHome, 'deleted.txt'), 'utf8');
  assert.match(deleted, new RegExp(`^--force ${last}$`, 'm'), "Codex's own records of it go too");
  assert.ok(!deleted.includes(own));
});

test('an archived, compressed Codex session goes too', async () => {
  const id = randomUUID();
  const folder = join(codexHome, 'archived_sessions');
  await mkdir(folder, { recursive: true });
  const line = JSON.stringify({ type: 'session_meta', payload: { id, session_id: id, cwd: paths.codexCwd } });
  const file = join(folder, `rollout-2026-01-01T00-00-00-${id}.jsonl.zst`);
  await writeFile(file, zstdCompressSync(`${line}\n${'x'.repeat(100_000)}`));
  // Bigger than one read, so the reader stops while the file is still open. That used to end the Orchestrator.
  const other = JSON.stringify({ type: 'session_meta', payload: { id: randomUUID(), cwd: '/elsewhere' } });
  const noise = randomBytes(2_000_000).toString('base64');
  await writeFile(join(folder, 'rollout-2026-01-02T00-00-00-other.jsonl.zst'), zstdCompressSync(`${other}\n${noise}`));
  const chat = await rt.store.create('codex-archived');
  await rt.turns.deleteChat(chat.id);
  await assert.rejects(access(file));
});

test('failed catalog refresh preserves known models, explains missing choices and retries early', async (t) => {
  const provider = rt.turns.providers().find((entry) => entry.id === 'codex');
  assert.ok(provider);
  const chat = await rt.store.create('catalog recovery');
  const choices = async () => (await provider.models()).map((model) => model.id);
  const known = await choices();
  assert.ok(known.includes('gpt-6-luna'));
  const marker = join(codexHome, 'invalid-catalog');
  await writeFile(marker, '');
  t.after(() => rm(marker, { force: true }));
  t.mock.timers.enable({ apis: ['Date'], now: Date.now() });
  t.mock.timers.tick(301_000);
  assert.deepEqual(await choices(), known);
  const send = () =>
    rt.turns.start(chat.id, {
      text: 'hello',
      providerId: 'codex',
      model: 'unlisted',
      effort: 'auto',
      contextUuids: [],
    });
  await assert.rejects(send(), /no readable model choices/);
  await rm(marker);
  t.mock.timers.tick(11_000);
  assert.deepEqual(await choices(), known);
  await assert.rejects(send(), /unknown model "unlisted"/);
});

test('Codex protocol changes preserve resumed searches and reject unknown actions without echoing input', async () => {
  const chat = await rt.store.create('protocol');
  for (const prompt of ['FAKE:future', 'FAKE:wrapped', 'FAKE:web', 'FAKE:generate']) {
    const events = await turn(chat.id, prompt, [], prompt !== 'FAKE:generate');
    assert.equal(events.filter(isEventType('turn.end')).at(-1)?.data.stopReason, 'end', prompt);
    if (prompt !== 'FAKE:future') {
      assert.ok(JSON.parse(await fakeFile('fake-codex-argv.json')).includes('resume'));
      assert.equal(
        events.filter(isEventType('tool.start'))[0]?.data.name,
        prompt === 'FAKE:generate' ? 'image_generation' : 'web_search',
      );
      assert.equal(events.filter(isEventType('tool.end'))[0]?.data.ok, true);
    }
  }
  for (const prompt of ['FAKE:unknown', 'FAKE:unsafe', 'FAKE:payload', 'FAKE:web']) {
    const fresh = await rt.store.create('unsupported');
    const events = await turn(fresh.id, prompt, [], prompt !== 'FAKE:web');
    assert.equal(events.filter(isEventType('turn.end')).at(-1)?.data.stopReason, 'error', prompt);
    assert.doesNotMatch(JSON.stringify(events), /PRIVATE/);
  }
});

test('native helpers work offline and named search follows the globe', async () => {
  const chat = await rt.store.create('helpers');
  const helpers = await turn(chat.id, 'FAKE:helpers', [], false);
  assert.equal(helpers.filter(isEventType('turn.end')).at(-1)?.data.stopReason, 'end');
  assert.match(await fakeFile('fake-codex-system.md'), /update_plan, get_context_remaining, clock.curr_time/);
  for (const web of [true, false]) {
    const events = await turn(chat.id, 'FAKE:named-search', [], web);
    assert.equal(events.filter(isEventType('turn.end')).at(-1)?.data.stopReason, web ? 'end' : 'error');
    assert.equal(events.filter(isEventType('tool.start')).length, web ? 1 : 0);
  }
});

test('helper names cannot carry extra payloads or grant unrelated capabilities', () => {
  const call = { type: 'tool_call', id: 'a', tool: 'update_plan' };
  assert.equal(codexItemKind({ ...call, arguments: {} }), 'unknown');
  assert.equal(codexItemKind({ ...call, id: '' }), 'unknown');
  for (const tool of [
    'apply_patch',
    'unknown_agent',
    'exec_command',
    'view_image',
    'request_permissions',
    'other.curr_time',
    'other.tool_search',
  ]) {
    assert.equal(codexItemKind({ ...call, tool }), 'unknown');
  }
});

test("Codex's own subagents stay off, and one that appears ends the turn", async () => {
  const chat = await rt.store.create('native delegation');
  const events = await turn(chat.id, 'FAKE:agents');
  assert.equal(events.filter(isEventType('turn.end')).at(-1)?.data.stopReason, 'error');
  assert.doesNotMatch(JSON.stringify(events), /PRIVATE/);
});

test('unrecognized subagent requests stop the turn without exposing their payload', async () => {
  const chat = await rt.store.create('unexpected delegation');
  const events = await turn(chat.id, 'FAKE:unknown-agent');
  assert.equal(events.filter(isEventType('turn.end')).at(-1)?.data.stopReason, 'error');
  assert.doesNotMatch(JSON.stringify(events), /PRIVATE/);
});

test('cloud raw access disables delegation and rejects unexpected child events', RAW_TOOLS, async () => {
  const chat = await rt.store.create('raw');
  const settings = new Settings({
    file: paths.settings,
    graph: 'AI Sandbox',
    fallback: () => ({ writes: false, edits: false, deletes: false }),
  });
  const original = await settings.advancedGraphTools();
  try {
    await settings.setAdvancedGraphTools({ enabled: true, localOnly: false });
    const events = await turn(chat.id, 'FAKE:agents');
    assert.equal(events.filter(isEventType('turn.end')).at(-1)?.data.stopReason, 'error');
    assert.doesNotMatch(JSON.stringify(events), /PRIVATE/);
    const argv = JSON.parse(await fakeFile('fake-codex-argv.json')) as string[];
    assert.ok(argv.includes('features.multi_agent_v2=false') && argv.includes('features.multi_agent=false'));
    assert.doesNotMatch(
      await fakeFile('fake-codex-system.md'),
      /subagent/,
      'never offer agents the turn does not have',
    );
  } finally {
    await settings.setAdvancedGraphTools(original);
  }
});

test('native chat actions work with web disabled and preserve exact names', async () => {
  const chat = await rt.store.create('chat actions');
  const events = await turn(chat.id, 'FAKE:chat-actions', [], false);
  assert.equal(events.filter(isEventType('turn.end')).at(-1)?.data.stopReason, 'end');
  assert.equal(events.filter(isEventType('tool.start')).length, 6);
  assert.equal(events.filter(isEventType('tool.end')).length, 6);
  for (const tool of [
    'sleep',
    'new_context_window',
    'request_user_input_async',
    'message_user.send_message_to_user_async',
  ]) {
    assert.equal(codexItemKind({ type: 'tool_call', id: 'a', tool }), 'chat');
  }
  assert.equal(codexItemKind({ type: 'tool_call', id: 'a', tool: 'tool_search', arguments: {} }), 'unknown');
});

test('malformed reports are logged privately and do not stop a valid answer', async (t) => {
  const { startErrorDocument } = await import('../src/observability/orchestrator-logger/index.ts');
  const folder = await mkdtemp(join(tmpdir(), 'event-log-'));
  t.after(() => rm(folder, { recursive: true, force: true }));
  const doc = startErrorDocument(folder);
  const chat = await rt.store.create('malformed');
  const events = await turn(chat.id, 'FAKE:malformed');
  assert.equal(events.filter(isEventType('turn.end')).at(-1)?.data.stopReason, 'end');
  const denied = await turn(chat.id, 'FAKE:malformed FAKE:badtool');
  assert.equal(denied.filter(isEventType('turn.end')).at(-1)?.data.stopReason, 'error');
  await doc.flush();
  const log = await readFile(doc.file, 'utf8');
  assert.match(log, /Provider event · codex .*malformed .*Invalid JSON line/);
  assert.match(log, /malformed .*category=tool/);
  assert.match(log, /unknown_informational/);
  assert.match(log, /prohibited .*category=command .*stop/);
  assert.doesNotMatch(log, /PRIVATE/);
});

test('Codex preview does not consume incremental context and receipt matches the actual CLI inputs', async () => {
  const chat = await rt.store.create('context inspection');
  await turn(chat.id, 'hello');
  const input = {
    providerId: 'codex',
    model: 'default',
    effort: 'medium' as const,
    text: 'What color are apples?',
    options: { instructions: 'Use plain language.' },
    contextUuids: [APPLES],
    contextItems: [{ uuid: APPLES, metadata: true, text: true, source: 'main' as const }],
  };
  const saved = await rt.store.get(chat.id);
  assert.ok(saved);
  const preview = await rt.turns.preview(saved, input);
  assert.ok(preview.resumed);
  assert.match(preview.sections.map((part) => part.text).join(''), APPLES_CONTEXT);
  assert.doesNotMatch(JSON.stringify(preview), /This one is secret|sk-should-never/);
  const started = await rt.turns.start(chat.id, input);
  await started.done;
  const receipt = rt.turns.prompts.get(chat.id, started.turnId);
  assert.ok(receipt);
  const boundary = receipt.sections.findIndex((section) => section.label === 'Time and web');
  assert.ok(boundary > 0);
  const system = receipt.sections
    .slice(0, boundary)
    .map((section) => section.text)
    .join('');
  assert.match(system, /Use plain language\./);
  assert.equal(system, await fakeFile('fake-codex-system.md'));
  const prompt = receipt.sections
    .slice(boundary)
    .map((section) => section.text)
    .join('');
  assert.match(prompt, APPLES_CONTEXT);
  assert.equal(prompt, await lastPrompt());
  const repeated = await rt.turns.preview(await rt.store.get(chat.id), input);
  const selected = repeated.sections.find((section) => section.label === 'Selected pages and blocks')?.text ?? '';
  assert.match(selected, /\[Current\]/);
  assert.match(selected, /Apples are red/);
  assert.ok(input.contextItems[0]);
  const metadata = await rt.turns.preview(await rt.store.get(chat.id), {
    ...input,
    contextItems: [{ ...input.contextItems[0], text: false }],
  });
  const header = metadata.sections.find((section) => section.label === 'Selected pages and blocks')?.text ?? '';
  assert.match(header, /\[Current\]/);
  assert.doesNotMatch(header, /Apples are red/);
});

test("Kraken's Codex searches the web only while the globe is on", async () => {
  for (const web of [true, false]) {
    const chat = await rt.store.create('kraken web');
    const input = {
      text: 'FAKE:web',
      providerId: 'codex',
      model: 'default',
      effort: 'auto' as const,
      contextUuids: [],
    };
    const events: OrchestratorEvent[] = [];
    const off = rt.turns.eventLog(chat.id).subscribe((event) => events.push(event));
    await (
      await rt.turns.start(chat.id, { ...input, web, options: { search: { mode: 'kraken', settings: KRAKEN_SEARCH } } })
    ).done;
    off();
    const steps = events.filter(isEventType('tool.start')).filter(({ data }) => data.name === 'web_search');
    assert.equal(
      steps.some(({ data }) => data.callId.startsWith('kraken-')),
      web,
    );
  }
});

test("Kraken runs in its own Codex session, which the chat's next message does not continue", async () => {
  const chat = await rt.store.create('kraken');
  const { done } = await rt.turns.start(chat.id, {
    text: 'Go deep',
    providerId: 'codex',
    model: 'default',
    effort: 'auto',
    contextUuids: [],
    options: { search: { mode: 'kraken', settings: KRAKEN_SEARCH } },
  });
  await done;
  assert.match(await fakeFile('fake-codex-prompt.txt'), /<kraken_report>\n[\s\S]+<\/kraken_report>/);

  const meta = await rt.store.get(chat.id);
  assert.equal(meta?.codexSessions?.length, 2);
  assert.equal(meta?.codexSession?.id, meta?.codexSessions?.at(-1));
  await turn(chat.id, 'next');
  const argv = JSON.parse(await fakeFile('fake-codex-argv.json')) as string[];
  assert.ok(argv.includes(meta?.codexSession?.id ?? 'missing'));
  assert.ok(!(await fakeFile('fake-codex-prompt.txt')).includes('kraken_report'));
});

/** Until `restore`, this process looks like Windows with Developer Mode off. */
function blockLinksAsWindows(): () => void {
  const platform = Object.getOwnPropertyDescriptor(process, 'platform') as PropertyDescriptor;
  const refused = Object.assign(new Error('operation not permitted'), { code: 'EPERM' });
  const link = mock.method(fsPromises, 'symlink', () => Promise.reject(refused));
  Object.defineProperty(process, 'platform', { ...platform, value: 'win32' });
  syncBuiltinESMExports();
  return () => {
    link.mock.restore();
    Object.defineProperty(process, 'platform', platform);
    syncBuiltinESMExports();
  };
}

test('/steer on Windows without Developer Mode says what to turn on, and adds nothing to the chat', async () => {
  const chat = await rt.store.create('codex steer');
  const { port } = rt.server.address() as AddressInfo;
  const steer = async (turnId: string) => {
    const response = await fetch(`http://127.0.0.1:${port}/v1/chats/${chat.id}/steer`, {
      method: 'POST',
      headers: { authorization: `Bearer ${tokens.plugin}`, 'content-type': 'application/json' },
      body: JSON.stringify({ turnId, text: 'focus on the dates' }),
    });
    return { status: response.status, body: await response.text() };
  };
  const input = {
    text: 'FAKE:hang',
    providerId: 'codex',
    model: 'default',
    effort: 'medium' as const,
    contextUuids: [],
  };
  await writeFile(join(codexHome, 'auth.json'), '{}');
  const restore = blockLinksAsWindows();

  try {
    const { turnId, done } = await rt.turns.start(chat.id, input);
    let answer = await steer(turnId);

    // The turn needs a moment to reach Codex. Until then the refusal has no reason.
    for (let tries = 0; tries < 100 && !answer.body.includes('Developer Mode'); tries++) {
      await sleep(50);
      answer = await steer(turnId);
    }

    restore();
    assert.equal(answer.status, 409);
    assert.match(answer.body, /turn it on.*remove \/steer/);
    rt.turns.cancel(chat.id);
    await done;
    assert.doesNotMatch((await steer(turnId)).body, /Developer Mode/, 'the reason goes with the turn');
    assert.doesNotMatch(JSON.stringify(await rt.store.messages(chat.id)), /focus on the dates/);
  } finally {
    restore();
    await rm(join(codexHome, 'auth.json'));
  }
});

test('Codex @ai sends system instructions and the note question to an ephemeral CLI without graph tools', async () => {
  const chat = await rt.store.create('minimal question');
  const { done } = await rt.turns.start(chat.id, {
    text: 'Say hello',
    providerId: 'codex',
    model: 'default',
    effort: 'low',
    mode: 'worker',
    contextUuids: [],
    web: false,
  });
  await done;
  assert.equal(await lastPrompt(), 'Say hello');
  const system = await fakeFile('fake-codex-system.md');
  assert.match(system, /personal assistant/);
  assert.match(system, /@ai note question/);
  assert.match(system, /No tools or web access/);
  const args = await lastArgv();
  assert.ok(args.includes('--ephemeral'));
  assert.ok(args.includes('web_search="disabled"'));
  assert.ok(!args.some((arg) => arg.includes('mcp_servers')));
  assert.equal((await rt.store.messages(chat.id)).at(-1)?.role, 'assistant');
});

test('only priority-capable Codex models advertise Fast', () => {
  const models = [[], [{ id: 'priority' }], [{ id: 'flex' }]].map((service_tiers, i) => ({
    slug: 'model-' + i,
    visibility: 'list',
    service_tiers,
  }));
  assert.deepEqual(
    modelsFromCatalog(JSON.stringify({ models })).map((m) => !!m.supportsFast),
    [false, true, false],
  );
});
