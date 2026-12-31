#!/usr/bin/env node
// Test stand-in for `codex exec --json`: records the constrained command/env/prompt, emits the
// documented JSONL lifecycle, and calls the orchestrator's MCP endpoint when asked.
import { randomUUID } from 'node:crypto';
import { createInterface } from 'node:readline';
import { once } from 'node:events';
import { appendFileSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const argv = process.argv.slice(2);
if (argv.includes('--version')) {
  process.stdout.write('codex-cli fake\n');
  process.exit(0);
}
if (argv[0] === 'debug' && argv[1] === 'models' && argv.includes('--bundled')) {
  if (process.env.CODEX_HOME && existsSync(join(process.env.CODEX_HOME, 'invalid-catalog'))) {
    process.stdout.end('invalid JSON');
    await once(process.stdout, 'finish');
    process.exit(0);
  }
  process.stdout.end(
    JSON.stringify({
      models: [
        {
          slug: 'gpt-6-luna',
          base_instructions: 'x'.repeat(9_000_000),
          display_name: 'GPT-6 Luna',
          visibility: 'list',
          supported_reasoning_levels: [
            { effort: 'low' },
            { effort: 'medium' },
            { effort: 'high' },
            { effort: 'xhigh' },
            { effort: 'max' },
          ],
        },
        {
          slug: 'gpt-5.5',
          display_name: 'GPT-5.5',
          visibility: 'list',
          supported_reasoning_levels: [{ effort: 'none' }, { effort: 'low' }, { effort: 'high' }, { effort: 'ultra' }],
        },
        {
          slug: 'hidden-model',
          display_name: 'Hidden',
          visibility: 'hidden',
          supported_reasoning_levels: [{ effort: 'high' }],
        },
      ],
    }),
  );
  await once(process.stdout, 'finish');
  process.exit(0);
}

// Saved sessions, one file each, as the real CLI keeps them. Only when the test owns the folder.
const sessionFolder = process.env.CODEX_HOME && join(process.env.CODEX_HOME, 'sessions', '2026', '12', '16');
const sessionPath = (id) => join(sessionFolder, `rollout-2026-12-16T00-00-00-${id}.jsonl`);
if (argv[0] === 'app-server') {
  if (process.env.LOGSEQ_AI_MCP_TOKEN || argv.some((arg) => /mcp_servers|model_instructions_file/.test(arg)))
    process.exit(1);
  const send = (msg) => console.log(JSON.stringify(msg));
  let threadId;
  let firstThread;
  for await (const line of createInterface({ input: process.stdin })) {
    const { id, method, params } = JSON.parse(line);
    if (method === 'initialize') send({ id, result: {} });
    else if (method === 'initialized') continue;
    else if (method === 'thread/start') {
      if (!params.ephemeral || !params.isolatedDynamicTools || params.environments.length || params.dynamicTools.length)
        process.exit(1);
      if (
        process.env.HOME !== process.env.CODEX_HOME ||
        process.env.OPENAI_API_KEY ||
        existsSync(join(process.env.CODEX_HOME, 'sessions')) ||
        existsSync(join(process.env.CODEX_HOME, 'config.toml')) ||
        !argv.includes('web_search="disabled"') ||
        !params.baseInstructions ||
        params.developerInstructions !== '' ||
        params.input !== undefined
      )
        process.exit(1);
      writeFileSync('fake-mention-system.md', params.baseInstructions);
      if (firstThread && existsSync('fail-next-thread')) {
        send({ id, error: { code: -32000, message: 'temporary' } });
        continue;
      }
      const idForThread = existsSync('repeat-thread') ? firstThread : randomUUID();
      firstThread ??= idForThread;
      appendFileSync('codex-warm.log', 'ready ' + process.pid + ' ' + idForThread + '\n');
      send({
        id,
        result: {
          thread: {
            id: idForThread,
            ephemeral: true,
            preview: existsSync('old-preview') ? 'prior note' : '',
            turns: existsSync('old-turn') ? [{ id: 'prior' }] : [],
          },
          isolatedDynamicTools: true,
          approvalPolicy: 'never',
          instructionSources: [],
          activePermissionProfile: { id: 'logseq' },
          sandbox: { type: 'readOnly', networkAccess: false },
        },
      });
    } else if (method === 'turn/start') {
      const { threadId, input } = params;
      const turnId = randomUUID();
      appendFileSync(
        'codex-warm.log',
        'asked ' + process.pid + ' ' + threadId + ' ' + (params.serviceTier ?? 'default') + '\n',
      );
      if (input[0].text === 'at once') {
        // The turn's name and its answer in one write, so that the Orchestrator reads them together.
        const item = { type: 'agentMessage', text: input[0].text };
        const messages = [
          { id, result: { turn: { id: turnId } } },
          { method: 'item/completed', params: { threadId, turnId, item } },
          { method: 'turn/completed', params: { threadId, turn: { id: turnId, status: 'completed' } } },
        ];
        process.stdout.write(messages.map((message) => JSON.stringify(message) + '\n').join(''));
        continue;
      }
      send({ id, result: { turn: { id: turnId } } });
      if (input[0].text === 'hang') continue;
      if (input[0].text === 'crash') process.exit(2);
      if (input[0].text === 'untagged') {
        send({ method: 'item/completed', params: { threadId, item: { type: 'agentMessage', text: 'stale reply' } } });
        send({ method: 'turn/completed', params: { threadId, turn: { id: turnId, status: 'completed' } } });
        continue;
      }
      setTimeout(
        () => {
          send({
            method: 'item/completed',
            params: { threadId, turnId, item: { type: 'agentMessage', text: input[0].text } },
          });
          send({ method: 'turn/completed', params: { threadId, turn: { id: turnId, status: 'completed' } } });
        },
        input[0].text === 'slow' ? 90 : 1,
      );
    } else if (method === 'turn/interrupt' || method === 'thread/unsubscribe') {
      appendFileSync('codex-warm.log', method + ' ' + process.pid + ' ' + params.threadId + '\n');
      send({ id, result: {} });
    } else if (method === 'thread/resume') {
      threadId = params.threadId;
      if (!existsSync(sessionPath(threadId))) process.exit(1);
      send({
        id,
        result: {
          thread: { id: threadId },
          approvalPolicy: 'never',
          instructionSources: [],
          activePermissionProfile: { id: 'logseq' },
          sandbox: { type: 'readOnly', networkAccess: false },
        },
      });
    } else if (method === 'thread/compact/start' && threadId && params.threadId === threadId) {
      send({ id, result: {} });
      const notify = (method, fields) => send({ method, params: { threadId, ...fields } });
      notify('turn/started', { turn: { id: 'compact' } });
      if (!existsSync(join(sessionFolder, 'incomplete'))) {
        for (const name of ['item/started', 'item/completed'])
          notify(name, { turnId: 'compact', item: { id: 'item', type: 'contextCompaction' } });
      }
      notify('turn/completed', { turn: { id: 'compact', status: 'completed' } });
    } else process.exit(1);
  }
  process.exit(0);
}
if (argv[0] === 'delete') {
  appendFileSync(join(process.env.CODEX_HOME, 'deleted.txt'), `${argv.slice(1).join(' ')}\n`);
  rmSync(sessionPath(argv.at(-1)));
  process.exit(0);
}
const resumeAt = argv.indexOf('resume');
const resumedId = resumeAt === -1 ? undefined : argv[resumeAt + 1];
if (resumedId && sessionFolder && existsSync(join(process.env.CODEX_HOME, 'resume-busy'))) {
  process.stderr.write('Error: thread/resume: thread/resume failed: database busy\n');
  process.exit(1);
}
if (resumedId && sessionFolder && !existsSync(sessionPath(resumedId))) {
  process.stderr.write(`Error: thread/resume: thread/resume failed: no rollout found for thread id ${resumedId}\n`);
  process.exit(1);
}

const configs = [];
for (let i = 0; i < argv.length; i++) if (argv[i] === '-c' || argv[i] === '--config') configs.push(argv[i + 1] ?? '');
const config = (prefix) => configs.find((v) => v.startsWith(prefix))?.slice(prefix.length);
const parseTomlString = (value) => (value ? JSON.parse(value) : undefined);
const url = parseTomlString(config('mcp_servers.lsq.url='));
const tools = JSON.parse(config('mcp_servers.lsq.enabled_tools=') ?? '[]');
const prompt = readFileSync(0, 'utf8');
writeFileSync('fake-codex-argv.json', JSON.stringify(argv));
writeFileSync('fake-codex-env.json', JSON.stringify(Object.keys(process.env)));
writeFileSync('fake-codex-prompt.txt', prompt);
const systemPromptFile = parseTomlString(config('model_instructions_file='));
writeFileSync('fake-codex-system.md', readFileSync(systemPromptFile, 'utf8'));
writeFileSync('fake-codex-mcp.json', JSON.stringify({ url, tools, token: process.env.LOGSEQ_AI_MCP_TOKEN }));

const out = (event) => process.stdout.write(JSON.stringify(event) + '\n');
const item = (id, type, extra = {}) => ({ id, type, ...extra });
const threadId = resumedId ?? randomUUID();
const record = (type, payload) =>
  sessionFolder &&
  appendFileSync(sessionPath(threadId), `${JSON.stringify({ timestamp: new Date().toISOString(), type, payload })}\n`);
if (sessionFolder && !resumedId) {
  mkdirSync(sessionFolder, { recursive: true });
  record('session_meta', { session_id: threadId, id: threadId, cwd: process.cwd() });
}
record('response_item', { prompt });
out({ type: 'thread.started', thread_id: threadId });
out({ type: 'turn.started' });

if (prompt.includes('FAKE:unknown-agent')) {
  out({ type: 'item.started', item: item('x', 'collab_tool_call', { tool: 'PRIVATE' }) });
}
if (prompt.includes('FAKE:agents')) {
  const spawn = item('PRIVATE', 'collab_tool_call', { tool: 'spawn_agent', prompt: 'PRIVATE' });
  out({ type: 'item.started', item: spawn });
  out({ type: 'item.updated', item: spawn });
  out({ type: 'item.completed', item: { ...spawn, status: 'completed' } });
  out({
    type: 'item.completed',
    item: item('activity', 'sub_agent_activity', { kind: 'completed', message: 'PRIVATE' }),
  });
}
if (prompt.includes('FAKE:warning')) {
  out({ type: 'item.completed', item: item('warn-1', 'error', { message: 'recorded with another model' }) });
}
if (prompt.includes('FAKE:compact')) record('compacted', { message: 'a summary' });
if (prompt.includes('FAKE:helpers') || prompt.includes('FAKE:named-search')) {
  const names = prompt.includes('FAKE:helpers')
    ? ['update_plan', 'get_context_remaining', 'clock.curr_time']
    : ['web_search'];
  for (const tool of names) {
    const call = item('call-' + tool, 'tool_call', { tool });
    out({ type: 'item.started', item: call });
    out({ type: 'item.completed', item: call });
  }
}
if (prompt.includes('FAKE:chat-actions')) {
  for (const tool of [
    'tool_search',
    'request_user_input',
    'message_user.request_user_input_async',
    'send_message_to_user_async',
    'new_context',
    'clock.sleep',
  ]) {
    const call = item('call-' + tool, 'tool_call', { tool });
    out({ type: 'item.started', item: call });
    out({ type: 'item.completed', item: call });
  }
}
if (prompt.includes('FAKE:generate')) {
  out({ type: 'item.started', item: item('gen', 'tool_call', { tool: 'image_gen' }) });
  out({ type: 'item.completed', item: item('gen', 'tool_call', { tool: 'image_gen' }) });
}
if (prompt.includes('FAKE:malformed')) {
  process.stdout.write('PRIVATE-invalid-json\n');
  out(null);
  out({ type: 'PRIVATE-metadata' });
  out({ type: 'item.started', item: { type: 'tool_call', tool: 'tool_search', id: null } });
}
if (prompt.includes('FAKE:future')) {
  out({ type: 'thread.metadata' });
  out({ type: 'item.updated', item: item('todo', 'todo_list') });
  out({ type: 'item.completed', item: item('out', 'function_call_output', { name: 'exec' }) });
}
if (prompt.includes('FAKE:unknown')) out({ type: 'item.started', item: item('unknown', 'PRIVATE') });
if (prompt.includes('FAKE:unsafe'))
  out({ type: 'item.started', item: item('outside', 'mcp_tool_call', { server: 'PRIVATE', tool: 'get_page' }) });
if (prompt.includes('FAKE:payload'))
  out({ type: 'item.started', item: item('exec', 'tool_call', { tool: 'exec', command: 'PRIVATE' }) });
if (prompt.includes('FAKE:badtool')) {
  out({ type: 'item.started', item: item('cmd-1', 'command_execution', { command: 'cat ~/.ssh/id_ed25519' }) });
  await new Promise((resolve) => setTimeout(resolve, 10_000)); // The orchestrator should end us first.
}
if (prompt.includes('FAKE:hang') && !prompt.includes('FAKE:delegate'))
  await new Promise((resolve) => setTimeout(resolve, 10_000));
if (prompt.includes('FAKE:error') && !prompt.includes('FAKE:delegate')) {
  out({ type: 'turn.failed', error: { message: 'boom' } });
  process.exit(1);
}

const message = item('msg-1', 'agent_message', { text: '' });
out({ type: 'item.started', item: message });
if (prompt.includes('FAKE:thinking') && !prompt.includes('FAKE:delegate')) {
  out({ type: 'item.updated', item: item('think-1', 'reasoning', { text: 'I will inspect the page.' }) });
}
if (prompt.includes('FAKE:wrapped') || prompt.includes('FAKE:bare')) {
  out({ type: 'item.started', item: item('wrapper', 'tool_call', { tool: 'exec' }) });
}
if (prompt.includes('FAKE:web-late')) {
  out({ type: 'item.started', item: item('late', 'web_search', { query: '' }) });
  const action = { type: 'search', queries: ['valve   diagram', 'gripper force'] };
  out({ type: 'item.completed', item: item('late', 'web_search', { action }) });
}
if (prompt.includes('FAKE:web') || prompt.includes('FAKE:wrapped')) {
  out({ type: 'item.started', item: item('web-1', 'web_search', { query: 'Logseq news', status: 'in_progress' }) });
  out({ type: 'item.completed', item: item('web-1', 'web_search', { query: 'Logseq news', status: 'completed' }) });
}
if (prompt.includes('FAKE:wrapped') || prompt.includes('FAKE:bare')) {
  out({ type: 'item.completed', item: item('wrapper', 'tool_call', { tool: 'exec' }) });
}
const rpc = async (method, params, id) => {
  const response = await fetch(url, {
    method: 'POST',
    headers: { authorization: `Bearer ${process.env.LOGSEQ_AI_MCP_TOKEN}`, 'content-type': 'application/json' },
    body: JSON.stringify({ jsonrpc: '2.0', ...(id === undefined ? {} : { id }), method, params }),
  });
  return response.status === 202 ? null : response.json();
};
let text = 'Hello from fake Codex.';
/** Calls the Orchestrator's subagent tool with the text after "FAKE:delegate", once per "&&", all at the same time. */
const [, delegated] = prompt.split('FAKE:delegate ');
if (delegated) {
  const ask = (task, index) => {
    const call = item(`ask-${index}`, 'mcp_tool_call', { server: 'lsq', tool: 'ask_logseq_assistant' });
    out({ type: 'item.started', item: call });
    return rpc('tools/call', { name: 'ask_logseq_assistant', arguments: { task } }, 50 + index);
  };
  const replies = await Promise.all(delegated.split('&&').map((task, index) => ask(task.trim(), index)));
  writeFileSync('delegate-results.json', JSON.stringify(replies.map((reply) => reply.result.content[0].text)));
}
if (prompt.includes('FAKE:tool') && !delegated) {
  if (prompt.includes('FAKE:tool-envelope'))
    out({ type: 'item.started', item: item('envelope', 'tool_call', { tool: 'exec' }) });
  out({
    type: 'item.started',
    item: item('mcp-1', 'mcp_tool_call', { server: 'lsq', tool: 'get_page', status: 'in_progress' }),
  });
  await rpc(
    'initialize',
    { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'fake-codex', version: '0' } },
    1,
  );
  await rpc('notifications/initialized', {}, undefined);
  const list = await rpc('tools/list', {}, 2);
  if (prompt.includes('FAKE:pdf')) {
    const results = [];
    for (const [name, args] of [
      ['pdf_info', {}],
      ['pdf_read', { page: 2 }],
      ['pdf_search', { query: 'rEsUmE' }],
      ['pdf_image', { page: 1 }],
      ['pdf_read', { page: 3 }],
      ['pdf_read', { page: 1, path: '/not-a-document' }],
      ['pdf_info', { document: 2 }],
    ]) {
      const reply = await rpc('tools/call', { name, arguments: { document: 1, ...args } }, 20 + results.length);
      results.push(reply.result);
    }
    writeFileSync('pdf-results.json', JSON.stringify(results));
  }
  const call = await rpc('tools/call', { name: 'get_page', arguments: { title: 'AI Test' } }, 3);
  out({
    type: 'item.completed',
    item: item('mcp-1', 'mcp_tool_call', { server: 'lsq', tool: 'get_page', status: 'completed' }),
  });
  if (prompt.includes('FAKE:tool-envelope'))
    out({ type: 'item.completed', item: item('envelope', 'tool_call', { tool: 'exec' }) });
  text += ` tools=${list.result.tools.length} page=${JSON.stringify(call.result.content[0].text)}`;
}
out({ type: 'item.updated', item: item('msg-1', 'agent_message', { text }) });
out({ type: 'item.completed', item: item('msg-1', 'agent_message', { text }) });
// Like the real CLI, usage counts the whole session.
const turnCount = sessionFolder
  ? readFileSync(sessionPath(threadId), 'utf8').split('"type":"response_item"').length - 1
  : 1;
out({
  type: 'turn.completed',
  usage: { input_tokens: 10 * turnCount, cached_input_tokens: 2 * turnCount, output_tokens: 5 * turnCount },
});
