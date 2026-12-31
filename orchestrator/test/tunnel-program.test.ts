import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdir, mkdtemp, readdir, readFile, stat, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, test } from 'node:test';
import { TUNNEL_CLIENT_MANIFEST } from '../src/mcp/chatgpt-tunnel/tunnel-client-manifest.ts';
import { TunnelProgram } from '../src/mcp/chatgpt-tunnel/tunnel-program.ts';
import type { TunnelProgramOptions } from '../src/mcp/chatgpt-tunnel/tunnel-program.ts';
import type { RunTool } from '../src/runtime/pinned-archive/types.ts';
import { buildZip, serveDownloads } from './fixtures/fake-electron.ts';

const VERSION = '1.2.0';
const NAME = `tunnel-client-v${VERSION}-darwin-arm64.zip`;
const zip = buildZip([{ name: 'tunnel-client', content: 'program' }]);
const changedZip = buildZip([{ name: 'tunnel-client', content: 'prograM' }]);
const escapingZip = buildZip([{ name: '../tunnel-client', content: 'program' }]);
const server = await serveDownloads({
  [`/v${VERSION}/${NAME}`]: zip,
  [`/changed/v${VERSION}/${NAME}`]: changedZip,
  [`/escaping/v${VERSION}/${NAME}`]: escapingZip,
});
after(() => server.close());

const pin = (file: Buffer) => ({
  version: VERSION,
  assets: {
    'darwin-arm64': { name: NAME, size: file.length, sha256: createHash('sha256').update(file).digest('hex') },
  },
});

/** Stands in for ditto, and leaves what OpenAI's zip holds. */
const unpack: RunTool = async (_program, args) => {
  const into = args[3] ?? '';
  for (const file of ['tunnel-client', 'cloudflared']) await writeFile(join(into, file), file);
  return { ok: true, stdout: '', stderr: '' };
};

async function setup(change: Partial<TunnelProgramOptions> = {}) {
  const folder = join(await mkdtemp(join(tmpdir(), 'lsai-tunnel-')), 'tunnel-client');
  const program = new TunnelProgram({
    ...{ folder, platform: 'darwin', arch: 'arm64', release: pin(zip) },
    ...{ downloadBase: server.base, fetch: globalThis.fetch, runTool: unpack },
    ...change,
  });
  return { program, folder };
}

async function addCopy(folder: string, version: string): Promise<string> {
  const file = join(folder, version, 'tunnel-client');
  await mkdir(join(folder, version), { recursive: true });
  await writeFile(file, version);
  return file;
}

test('the install keeps only the checked program, for this user alone, and is downloaded once', async () => {
  const { program, folder } = await setup();
  assert.deepEqual(program.offer(), { version: VERSION, bytes: zip.length });
  assert.equal(program.find(), undefined);

  const before = server.requests.length;
  await program.ensure();
  await program.ensure();
  assert.equal(server.requests.length - before, 1);

  const file = join(folder, VERSION, 'tunnel-client');
  assert.equal(program.find(), file);
  assert.equal(program.offer(), undefined);
  assert.equal((await stat(file)).mode & 0o777, 0o700);
  assert.deepEqual(await readdir(folder), [VERSION], 'no zip and no staging folder stays');
  assert.deepEqual(await readdir(join(folder, VERSION)), ['tunnel-client'], 'no cloudflared');
});

test('a changed file, an unsafe zip, a lost connection or a missing release installs nothing', async () => {
  const refuses = async (change: Partial<TunnelProgramOptions>, reason: RegExp) => {
    let unpacked = 0;
    const runTool: RunTool = (...call) => {
      unpacked += 1;
      return unpack(...call);
    };
    const { program, folder } = await setup({ runTool, ...change });
    await assert.rejects(program.ensure(), reason);
    assert.equal(unpacked, 0, 'nothing is unpacked');
    assert.equal(program.find(), undefined);
    assert.deepEqual(await readdir(folder), []);
  };
  await refuses({ downloadBase: `${server.base}/changed` }, /fingerprint/u);
  await refuses({ downloadBase: `${server.base}/escaping`, release: pin(escapingZip) }, /unsafe path/u);
  await refuses({ downloadBase: `${server.base}/nothing` }, /HTTP 404/u);
  await refuses({ fetch: () => Promise.reject(new TypeError('fetch failed')) }, /GitHub cannot be reached/u);

  const { program } = await setup({ arch: 'riscv64' });
  assert.equal(program.offer(), undefined);
  await assert.rejects(program.ensure(), /no tunnel program for this computer/u);
});

test('after a newer pin the old copy still works, until the update replaces it', async () => {
  const { program, folder } = await setup();
  await addCopy(folder, '0.9.0');
  const newest = await addCopy(folder, '0.10.0');
  assert.equal(program.find(), newest);
  assert.equal(program.offer()?.version, VERSION);

  const offline = new TunnelProgram({
    ...{ folder, platform: 'darwin', arch: 'arm64', release: pin(zip), downloadBase: server.base, runTool: unpack },
    fetch: () => Promise.reject(new TypeError('fetch failed')),
  });
  await offline.ensure();
  assert.equal(offline.find(), newest, 'offline, the old copy will do');

  await program.ensure();
  assert.equal(await readFile(program.find() ?? '', 'utf8'), 'tunnel-client');
  assert.deepEqual(await readdir(folder), [VERSION]);
});

test('every system has a pinned release from OpenAI', () => {
  const { version, assets } = TUNNEL_CLIENT_MANIFEST;
  assert.deepEqual(Object.keys(assets).toSorted(), [
    ...['darwin-arm64', 'darwin-x64', 'linux-arm64', 'linux-x64', 'win32-arm64', 'win32-x64'],
  ]);
  for (const { name, sha256 } of Object.values(assets)) {
    assert.ok(name.startsWith(`tunnel-client-v${version}-`));
    assert.match(sha256, /^[0-9a-f]{64}$/u);
  }
});
