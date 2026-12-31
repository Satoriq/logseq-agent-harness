import assert from 'node:assert/strict';
import { mkdir, mkdtemp, realpath, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import type { TestContext } from 'node:test';
import { reviewAgentMessage } from '../src/providers/claude-cli-provider/agent-message-review.ts';
import { claudeArgs, claudeCompactArgs, consultArgs } from '../src/providers/claude-cli-provider/claude-arguments.ts';
import { claudeSessionsFolder } from '../src/providers/claude-cli-provider/claude-sessions.ts';

const AGENT = 'a6640f28ab56e920a';
const SESSION = '00000000-0000-4000-8000-000000000001';
const OTHER_SESSION = '00000000-0000-4000-8000-000000000002';

/** Claude Code's folder with one session that started one subagent. */
async function setup(t: TestContext) {
  const home = await realpath(await mkdtemp(join(tmpdir(), 'lsai-agents-')));
  const before = process.env.CLAUDE_CONFIG_DIR;
  process.env.CLAUDE_CONFIG_DIR = join(home, 'claude');
  t.after(async () => {
    if (before === undefined) delete process.env.CLAUDE_CONFIG_DIR;
    else process.env.CLAUDE_CONFIG_DIR = before;
    await rm(home, { recursive: true, force: true });
  });
  const agents = join(await claudeSessionsFolder(home), SESSION, 'subagents');
  await mkdir(agents, { recursive: true });
  await writeFile(join(agents, `agent-${AGENT}.jsonl`), '');
  return async (to: unknown, options: { sessionId?: string; kind?: string } = {}) => {
    const input = { to, message: 'go on', ...(options.kind ? { recipient_kind: options.kind } : {}) };
    const session = { cwd: home, sessionId: options.sessionId ?? SESSION };
    return JSON.parse(await reviewAgentMessage(session, { tool_name: 'SendMessage', input }));
  };
}

test('a subagent of this chat gets the message as it was written', async (t) => {
  const send = await setup(t);
  assert.deepEqual(await send(AGENT, { kind: 'agent' }), {
    behavior: 'allow',
    updatedInput: { to: AGENT, message: 'go on', recipient_kind: 'agent' },
  });
  assert.equal((await send(AGENT)).behavior, 'allow', 'a claude that does not name the kind');
});

test('nobody else does: another session, an agent of another chat, a path or a missing name', async (t) => {
  const send = await setup(t);
  const refused = [
    ...[await send('my other session'), await send('release-notes', { kind: 'name' })],
    ...[await send(AGENT, { kind: 'name' }), await send(AGENT, { sessionId: OTHER_SESSION })],
    ...[await send(`../subagents/agent-${AGENT}`), await send('*'), await send(''), await send(undefined)],
  ];
  for (const { behavior, message } of refused) {
    assert.equal(behavior, 'deny');
    assert.match(message, /Only a subagent that you started in this chat/);
  }
});

test('Claude Code has to ask about each message, and takes none from other sessions', () => {
  const base = { mcpConfigPath: 'mcp', systemPromptFile: 'system', sessionId: SESSION, resume: false } as const;
  const chat = { ...base, restricted: true, model: 'opus', effort: 'auto' } as const;
  const valueOf = (args: string[], flag: string) => args[args.indexOf(flag) + 1] ?? '';
  const settingsOf = (args: string[]) => JSON.parse(valueOf(args, '--settings'));

  const args = claudeArgs({ ...chat, subagents: true, allowedTools: ['Agent', 'SendMessage', 'mcp__lsq__get_page'] });
  assert.equal(valueOf(args, '--allowedTools'), 'Agent(logseq-assistant),mcp__lsq__get_page');
  assert.match(valueOf(args, '--tools'), /SendMessage/);
  assert.deepEqual(settingsOf(args).permissions, { ask: ['SendMessage'] });

  const others = [
    claudeArgs({ ...chat, allowedTools: ['mcp__lsq__get_page'] }),
    claudeCompactArgs({ sessionId: SESSION, model: 'opus' }),
    consultArgs({ model: 'opus', restricted: true }),
  ];
  for (const each of [args, ...others]) assert.equal(settingsOf(each).crossSessionInbound, 'refuse');
});
