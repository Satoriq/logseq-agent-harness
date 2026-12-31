import assert from 'node:assert/strict';
import { test } from 'node:test';

import { KNOWN_SERVICES } from '../src/chat/mcp-picker/known-services.ts';
import { bareToken, findInputProblem } from '../src/chat/mcp-picker/server-input-check.ts';

const NOTION = 'https://mcp.notion.com/mcp';
const LINEAR = 'https://mcp.linear.app/mcp';
const GITHUB = 'https://api.githubcopilot.com/mcp/';
const OWN = 'https://example.com/mcp';
const check = (url: string, rest: { name?: string; token?: string; clientId?: string } = {}) =>
  findInputProblem({ name: 'Mine', url, ...rest });

test('correct input passes', () => {
  for (const { name, url, access } of KNOWN_SERVICES) {
    assert.equal(findInputProblem({ name, url, token: access === 'token' ? 'github_pat_1' : '' }), null, name);
  }
  assert.equal(check(OWN, { token: 'any-token', clientId: 'app' }), null);
  assert.equal(check(LINEAR, { token: 'lin_api_1' }), null, 'Linear takes its API keys');
  assert.equal(check(GITHUB, { clientId: 'app' }), null);
  assert.equal(check('https://api.githubcopilot.com/mcp/readonly', { token: 'ghp_1' }), null);
  assert.equal(check(NOTION, { token: 'unknown-format' }), null, 'Notion also has tokens for its MCP server');
  assert.equal(check('http://localhost:3000/mcp', { token: 'ghp_1' }), null, 'a program here may pass it on');
});

test('a token for the normal API of Notion leads to the browser sign-in', () => {
  const problem = check(NOTION, { token: 'ntn_1', clientId: 'app' });
  assert.match(problem?.text ?? '', /normal API/);
  assert.deepEqual([problem?.fixed, problem?.canIgnore], [{ name: 'Mine', url: NOTION }, true]);
  assert.match(check(NOTION, { clientId: 'app' })?.text ?? '', /needs no client ID/);
});

test('a token of one service is stopped before it goes to another', () => {
  assert.match(check(LINEAR, { token: 'ghp_secret' })?.text ?? '', /GitHub token.*mcp\.linear\.app/);
  assert.match(check(OWN, { token: 'sk-ant-secret' })?.text ?? '', /Anthropic token/);
  assert.match(check('https://notion.com.example.com/mcp', { token: 'ntn_secret' })?.text ?? '', /was not sent/);
  assert.match(check('https://evilgithub.com/mcp', { token: 'ghp_secret' })?.text ?? '', /was not sent/);
});

test('a token or an address in the wrong field is named without repeating it', () => {
  const problems = [
    check(OWN, { name: 'ghp_secret' }),
    check('ntn_secret'),
    check(OWN, { clientId: 'lin_api_secret' }),
    check(OWN, { token: 'https://example.com/secret' }),
  ];
  for (const problem of problems) {
    assert.ok(problem && !problem.canIgnore);
    assert.ok(!problem.text.includes('secret'));
  }
});

test('a website, a normal API or a half address gets the right one', () => {
  const fixed = (url: string) => check(url, { token: 'kept' })?.fixed;
  for (const url of [
    'https://www.notion.so/me',
    'https://api.notion.com/v1',
    'mcp.notion.com',
    'https://mcp.notion.com/sse',
  ]) {
    assert.deepEqual(fixed(url), { name: 'Mine', url: NOTION, token: 'kept' }, url);
  }
  assert.equal(fixed('https://github.com/settings')?.url, GITHUB);
  assert.equal(fixed('mcp.linear.app/mcp')?.url, LINEAR);
  assert.equal(fixed('example.com/mcp')?.url, OWN);
  assert.equal(fixed('localhost:3000/mcp')?.url, 'http://localhost:3000/mcp');
  assert.equal(check('not an address'), null, 'the Orchestrator says what is wrong with it');
});

test('known services say what they need', () => {
  assert.match(check(GITHUB)?.text ?? '', /GitHub needs a token/);
  const open = check('https://mcp.deepwiki.com/mcp', { token: 'any-token' });
  assert.match(open?.text ?? '', /open to everyone/);
  assert.deepEqual(open?.fixed, { name: 'Mine', url: 'https://mcp.deepwiki.com/mcp' });
});

test('a pasted header is cut to its token', () => {
  assert.deepEqual(['Bearer abc', ' Authorization: Bearer abc ', 'abc', 'bearerabc'].map(bareToken), [
    'abc',
    'abc',
    'abc',
    'bearerabc',
  ]);
});
