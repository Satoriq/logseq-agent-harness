import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import type { TestContext } from 'node:test';
import type { McpSignIn } from '../../core/src/contracts/mcp-servers.ts';
import { McpServers } from '../src/mcp/server-connections/index.ts';
import { readChallenge } from '../src/mcp/server-sign-in/index.ts';
import { safeAddress } from '../src/mcp/server-sign-in/sign-in-http.ts';
import { getLongSecret, removeLongSecret, setLongSecret } from '../src/security/keychain-secrets/index.ts';
import type { Secrets } from '../src/security/keychain-secrets/index.ts';
import { FakeMcpServer } from './fixtures/fake-mcp-server.ts';
import { FakeSignInService } from './fixtures/fake-sign-in-service.ts';

const SIGNAL = new AbortController().signal;

/** A password store as strict as the real ones about what one entry holds. */
function memorySecrets(): Secrets & { saved: Map<string, string> } {
  const saved = new Map<string, string>();
  return {
    saved,
    has: async (name) => saved.has(name),
    get: async (name) => saved.get(name) ?? null,
    set: async (name, value) => {
      if (!/^[a-z0-9-]{1,48}$/.test(name) || !/^[\x21-\x7e]{1,1800}$/.test(value)) return false;
      saved.set(name, value);
      return true;
    },
    remove: async (name) => saved.delete(name),
  };
}

async function setup(t: TestContext) {
  const [remote, service] = [new FakeMcpServer(), new FakeSignInService()];
  const url = await remote.start();
  const issuer = await service.start();
  const directory = await mkdtemp(join(tmpdir(), 'lsai-sign-in-'));
  t.after(async () => {
    await Promise.all([remote.stop(), service.stop()]);
    await rm(directory, { recursive: true, force: true });
  });
  const file = join(directory, 'mcp-servers.json');
  const secrets = memorySecrets();
  const open = () => new McpServers({ file, secrets, orchestratorPort: () => 47615 });
  const servers = open();
  const { origin } = new URL(url);
  remote.token = 'nobody has this one';
  remote.challenge = `Bearer realm="x", resource_metadata="${origin}/about", scope="read write"`;
  remote.documents.set('/about', { resource: url, authorization_servers: [issuer], scopes_supported: ['all'] });

  const settled = async (signIn: McpSignIn | null, from = servers) => {
    assert.ok(signIn);
    for (let tries = 0; tries < 200; tries += 1) {
      const progress = from.signInProgress(signIn.id);
      if (progress?.state !== 'waiting') return progress;
      await new Promise((resolve) => setTimeout(resolve, 10));
    }
    assert.fail('the sign-in never ended');
  };
  /** Signs in as the user would. The server accepts the newest token from then on. */
  const signIn = async (step: McpSignIn | null, from = servers) => {
    assert.ok(step);
    const pending = service.visit(step.url);
    Object.defineProperty(remote, 'token', { configurable: true, get: () => service.accessToken });
    const visit = await pending;
    return { ...visit, progress: await settled(step, from) };
  };
  const echo = async (from = servers) => {
    const [server] = await from.enabled();
    const [tool] = await from.tools(server!);
    return from.call(server!, { tool: tool!, toolArguments: { text: 'hi' }, signal: SIGNAL });
  };
  return { remote, service, url, origin, issuer, file, secrets, servers, open, settled, signIn, echo };
}

test('a server that wants a sign-in is added after the user signed in, with tokens only in the password store', async (t) => {
  const { service, url, file, secrets, servers, open, signIn, echo } = await setup(t);
  const step = await servers.add({ name: 'Tracker', url });
  assert.deepEqual([await servers.list(), secrets.saved.size], [[], 0], 'nothing is saved before the sign-in');
  const { status, asked, progress } = await signIn(step);
  assert.deepEqual([status, progress], [200, { state: 'done' }]);
  assert.equal(asked.get('theme'), 'dark', 'the service keeps its own parameters');
  assert.equal(asked.get('scope'), 'read write offline_access');
  assert.equal(asked.get('resource'), url);
  assert.equal(asked.get('code_challenge_method'), 'S256');
  assert.match(asked.get('redirect_uri') ?? '', /^http:\/\/127\.0\.0\.1:\d+\/callback$/);
  assert.deepEqual(service.registrations[0].redirect_uris, [asked.get('redirect_uri')]);
  assert.equal(service.registrations[0].application_type, 'native');
  assert.equal(service.tokenRequests[0]?.form.resource, url);

  assert.equal((await echo()).text, 'hi');
  const [server] = await servers.list();
  assert.deepEqual([server?.hasSignIn, server?.needsSignIn], [true, undefined]);
  const visible = (await readFile(file, 'utf8')) + JSON.stringify(await servers.list());
  assert.ok(!/access-|refresh-|registered-app/.test(visible));
  assert.ok(secrets.saved.size > 2, 'a long sign-in is split over several entries');

  assert.equal((await echo(open())).text, 'hi', 'it is still signed in after a restart');
  await servers.remove(server!.id);
  assert.equal(secrets.saved.size, 0, 'nothing is left behind');
});

test('tokens are renewed in time, after a refusal and only once for calls at the same moment', async (t) => {
  const { service, url, servers, open, signIn, echo } = await setup(t);
  service.expiresIn = 1;
  await signIn(await servers.add({ name: 'Tracker', url }));
  const renewals = () => service.tokenRequests.filter(({ form }) => form.grant_type === 'refresh_token').length;
  const before = renewals();
  service.expiresIn = undefined;
  await Promise.all([echo(), echo(), echo()]);
  assert.equal(renewals(), before + 1);

  service.accessToken = 'revoked everywhere';
  assert.equal((await echo()).text, 'hi', 'the refused call is sent again with the new token');
  assert.equal(renewals(), before + 2);
  assert.equal((await echo(open())).text, 'hi', 'the renewed sign-in was saved');
  assert.equal(renewals(), before + 2);
});

test('a sign-in that ended says so, and signing in again repairs it', async (t) => {
  const { service, url, servers, signIn, echo } = await setup(t);
  await signIn(await servers.add({ name: 'Tracker', url }));
  service.accessToken = 'revoked everywhere';
  service.refusal = { status: 200, body: { error: 'bad_refresh_token', error_description: 'SECRET WORDS' } };
  await assert.rejects(echo(), (error: Error) => /Sign in again/.test(error.message) && !/SECRET/.test(error.message));
  const [server] = await servers.list();
  assert.equal(server?.needsSignIn, true);

  service.refusal = null;
  const { progress } = await signIn(await servers.signIn(server!.id));
  assert.deepEqual(progress, { state: 'done' });
  assert.equal((await echo()).text, 'hi');
  assert.equal((await servers.list())[0]?.needsSignIn, undefined);
  assert.equal((await servers.list()).length, 1);
});

test('a missing permission is asked for together with the ones from before', async (t) => {
  const { remote, url, servers, signIn, echo } = await setup(t);
  await signIn(await servers.add({ name: 'Tracker', url }));
  const [server] = await servers.enabled();
  await servers.tools(server!);
  Object.defineProperty(remote, 'token', { configurable: true, value: 'another' });
  const { challenge } = remote;
  Object.assign(remote, { refusalStatus: 403, challenge: 'Bearer error="insufficient_scope", scope="delete"' });
  await assert.rejects(echo(), /refused access/);
  assert.equal((await servers.list())[0]?.needsSignIn, true);

  Object.assign(remote, { refusalStatus: 401, challenge });
  const { asked } = await signIn(await servers.signIn(server!.id));
  assert.equal(asked.get('scope'), 'read write offline_access delete');
});

test('an answer from the wrong place, a refusal and a cancelled sign-in save nothing', async (t) => {
  const { service, url, secrets, servers, settled } = await setup(t);
  const add = async () => (await servers.add({ name: 'Tracker', url }))!;

  let step = await add();
  service.returned = { state: 'guessed' };
  assert.equal((await service.visit(step.url)).status, 404);
  assert.equal(servers.signInProgress(step.id)?.state, 'waiting', 'a stranger can not end the sign-in');
  service.returned = { iss: 'https://evil.example' };
  await service.visit(step.url);
  assert.match((await settled(step))?.error ?? '', /another sign-in service/);

  step = await add();
  service.returned = { iss: null };
  await service.visit(step.url);
  assert.match((await settled(step))?.error ?? '', /another sign-in service/, 'it promised to name itself');

  step = await add();
  service.returned = { code: null, error: 'access_denied', error_description: 'SECRET WORDS' };
  await service.visit(step.url);
  assert.match((await settled(step))?.error ?? '', /^The sign-in was cancelled in the browser/);

  service.returned = {};
  const first = await add();
  step = await add();
  assert.equal(servers.signInProgress(first.id), null, 'a new sign-in ends the older one');
  assert.equal((await service.visit(first.url)).status, 404, 'and its page is not known any more');
  servers.cancelSignIn(step.id);
  assert.match((await settled(step))?.error ?? '', /was cancelled/);
  assert.equal(service.tokenRequests.length, 0, 'no code was ever used');
  assert.deepEqual([await servers.list(), secrets.saved.size], [[], 0]);
});

test('a service without registration needs an app of the user, whose secret goes only there', async (t) => {
  const { remote, service, url, servers, signIn } = await setup(t);
  service.description = { registration_endpoint: undefined };
  await assert.rejects(servers.add({ name: 'Tracker', url }), /client ID.*Or paste a token/);
  await assert.rejects(servers.add({ name: 'Tracker', url, clientSecret: 'only' }), /needs its client ID/);
  const own = { clientId: 'my-app', clientSecret: 'my-secret' };
  const { asked } = await signIn(await servers.add({ name: 'Tracker', url, ...own }));
  assert.equal(asked.get('client_id'), 'my-app');
  assert.equal(service.tokenRequests[0]?.form.client_secret, 'my-secret');

  const other = new FakeSignInService();
  t.after(() => other.stop());
  remote.documents.set('/about', { resource: url, authorization_servers: [await other.start()] });
  Object.defineProperty(remote, 'token', { configurable: true, value: 'another' });
  const [server] = await servers.enabled();
  await assert.rejects(servers.signIn(server!.id), /another sign-in service/);
  assert.equal(other.tokenRequests.length, 0);
});

test('a refused token points to the browser sign-in, only where that works without an app of your own', async (t) => {
  const { service, url, secrets, servers } = await setup(t);
  const add = () => servers.add({ name: 'Tracker', url, token: 'wrong-token', clientId: 'my-app' });
  await assert.rejects(add(), /clear the Token field and the fields under "More"/);
  service.description = { registration_endpoint: undefined };
  await assert.rejects(add(), /missing, wrong or no longer/);
  assert.equal(service.registrations.length, 0, 'looking for a sign-in does not start one');
  assert.deepEqual([await servers.list(), secrets.saved.size], [[], 0]);
});

test('a description that is not honest or not safe is not used', async (t) => {
  const { remote, service, url, issuer, servers } = await setup(t);
  const add = () => servers.add({ name: 'Tracker', url });
  service.description = { issuer: 'https://honest.example' };
  await assert.rejects(add(), /for another address/);
  service.description = { code_challenge_methods_supported: undefined };
  await assert.rejects(add(), /PKCE/);
  service.description = { token_endpoint: 'http://example.com/token' };
  await assert.rejects(add(), /must start with https/);
  service.description = {};
  remote.documents.set('/about', { resource: 'https://other.example/mcp', authorization_servers: [issuer] });
  await assert.rejects(add(), /for another address/);
  remote.documents.clear();
  remote.challenge = null;
  await assert.rejects(add(), /offers no sign-in, so it needs a token/);
  await assert.rejects(servers.add({ name: 'Tracker', url, token: 'wrong-token' }), /missing, wrong or no longer/);

  assert.throws(() => safeAddress('https://127.0.0.1/token', 'https://example.com/mcp'), /not safe/);
  assert.throws(() => safeAddress('https://user:pass@example.com', 'https://example.com/mcp'), /not safe/);
  assert.throws(() => safeAddress('javascript:alert(1)', url), /not safe/);
  assert.equal(safeAddress('https://a.example/x', 'https://example.com/mcp'), 'https://a.example/x');
});

test('the refusal header is read with and without quotes, and other schemes are ignored', () => {
  assert.deepEqual(readChallenge('Bearer error=insufficient_scope, scope="a b", resource_metadata="https://x/y"'), {
    metadataUrl: 'https://x/y',
    scope: 'a b',
    isScopeMissing: true,
  });
  assert.deepEqual(readChallenge('Basic realm="x"'), { metadataUrl: null, scope: null, isScopeMissing: false });
});

test('a long secret is split, replaced and removed as one', async () => {
  const secrets = memorySecrets();
  const long = `{"token":"${'ключ '.repeat(1500)}"}`;
  assert.equal(await setLongSecret(secrets, 'mcp-a', long), true);
  assert.equal(await getLongSecret(secrets, 'mcp-a'), long);
  assert.ok(secrets.saved.size > 3);
  assert.equal(await setLongSecret(secrets, 'mcp-a', 'short-token'), true);
  assert.deepEqual([...secrets.saved], [['mcp-a', 'short-token']], 'the old parts are gone');
  await setLongSecret(secrets, 'mcp-a', long);
  secrets.saved.set('mcp-a-2', 'damaged');
  assert.equal(await getLongSecret(secrets, 'mcp-a'), null, 'half a secret is none');
  await removeLongSecret(secrets, 'mcp-a');
  assert.equal(secrets.saved.size, 0);
  assert.equal(await setLongSecret({ ...secrets, set: async () => false }, 'mcp-a', long), false);
});
