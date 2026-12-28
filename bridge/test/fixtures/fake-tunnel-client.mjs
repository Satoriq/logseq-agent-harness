#!/usr/bin/env node
// Stands in for OpenAI's tunnel-client (v0.0.23): starts the command from --mcp.command without a shell, sends it
// one request as a call from ChatGPT would, and serves the same status page. The key decides what "OpenAI" says.
import { spawn } from 'node:child_process';
import { rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { splitCommand } from './split-command.ts';

const flag = (name) => process.argv.find((each) => each.startsWith(`--${name}=`))?.slice(name.length + 3);
const { CONTROL_PLANE_API_KEY: key = '', LOG_HTTP_RAW_UNSAFE: rawLog = null } = process.env;
const statusFile = flag('health.url-file');
if (key.includes('crash')) process.exit(1);

const [program, ...args] = splitCommand(flag('mcp.command'));
const adapter = spawn(program, args, { stdio: ['pipe', 'pipe', 'ignore'] });
adapter.stdout.once('data', (chunk) => {
  const told = { id: flag('control-plane.tunnel-id'), args: process.argv.slice(2), key, rawLog, answer: String(chunk) };
  writeFileSync(`${statusFile}.told.json`, JSON.stringify(told));
});
adapter.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/list' })}\n`);

const refused = { status: 'degraded', state: 'backoff', details: { failure_category: 'http_error', http_status: 401 } };
const server = createServer((request, response) => {
  if (request.url !== '/health/control-plane') return void response.writeHead(404).end();
  response.end(JSON.stringify(key.includes('refused') ? refused : { status: 'ok', state: 'idle', details: {} }));
});
server.listen(0, '127.0.0.1', () => writeFileSync(statusFile, `http://127.0.0.1:${server.address().port}`));

process.on('SIGTERM', () => {
  rmSync(statusFile, { force: true });
  process.exit(0);
});
