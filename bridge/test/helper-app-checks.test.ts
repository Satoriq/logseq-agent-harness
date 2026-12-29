import assert from 'node:assert/strict';
import { mkdtemp, readFile, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { disableNodeFuses, readNodeFuses } from '../src/automation/helper-app/electron-fuses.ts';
import { ELECTRON_MANIFEST } from '../src/automation/helper-app/electron-manifest.ts';
import { acquireInstallLock } from '../src/automation/helper-app/install-lock.ts';
import { linuxSandboxState } from '../src/automation/helper-app/linux-sandbox.ts';
import { listZipEntries } from '../src/runtime/pinned-archive/zip-entries.ts';
import { checkZipEntries } from '../src/runtime/pinned-archive/zip-safety.ts';
import { buildZip, ELECTRON_42_WIRE, fakeFramework, SENTINEL } from './fixtures/fake-electron.ts';
import type { FixtureEntry } from './fixtures/fake-electron.ts';

const LIMIT = 1_000_000;
const SHA256 = /^[0-9a-f]{64}$/u;

async function temporaryFolder(): Promise<string> {
  return mkdtemp(join(tmpdir(), 'lsai-helper-'));
}

async function zipFile(entries: readonly FixtureEntry[]): Promise<string> {
  const file = join(await temporaryFolder(), 'electron.zip');
  await writeFile(file, buildZip(entries));
  return file;
}

async function check(entries: readonly FixtureEntry[], limit = LIMIT): Promise<void> {
  checkZipEntries(await listZipEntries(await zipFile(entries), 100), limit);
}

const MAC_LINKS: FixtureEntry[] = [
  { name: 'Electron.app/Contents/MacOS/Electron', content: 'binary' },
  { name: 'Electron.app/Contents/Frameworks/E.framework/Versions/A/E', content: 'framework' },
  { name: 'Electron.app/Contents/Frameworks/E.framework/Versions/Current', linkTarget: 'A' },
  { name: 'Electron.app/Contents/Frameworks/E.framework/E', linkTarget: 'Versions/Current/E' },
];

test('the zip reader lists files and the targets of links', async () => {
  const entries = await listZipEntries(await zipFile(MAC_LINKS), 100);
  assert.deepEqual(
    entries.map(({ name, isSymlink, linkTarget }) => ({ name, isSymlink, linkTarget })),
    [
      { name: MAC_LINKS[0]?.name, isSymlink: false, linkTarget: undefined },
      { name: MAC_LINKS[1]?.name, isSymlink: false, linkTarget: undefined },
      { name: MAC_LINKS[2]?.name, isSymlink: true, linkTarget: 'A' },
      { name: MAC_LINKS[3]?.name, isSymlink: true, linkTarget: 'Versions/Current/E' },
    ],
  );
});

test("a zip shaped like Electron's macOS release passes, links inside the framework included", async () => {
  await check(MAC_LINKS);
});

test('paths that leave the folder are refused before anything is extracted', async () => {
  for (const name of ['../outside', 'a/../../outside', '/etc/passwd', 'C:/Windows/x', 'a\\..\\b']) {
    await assert.rejects(check([{ name, content: 'x' }]), /unsafe path/u, name);
  }
});

test('a link that points outside the folder is refused', async () => {
  for (const linkTarget of ['../../..', '/etc', 'a/../../..']) {
    await assert.rejects(check([{ name: 'Electron.app/link', linkTarget }]), /points outside/u, linkTarget);
  }
});

test('an entry stored under a linked folder is refused, so link chains cannot walk out', async () => {
  await assert.rejects(
    check([
      { name: 'a/up', linkTarget: '..' },
      { name: 'a/up/escape', linkTarget: '../..' },
    ]),
    /inside a linked folder/u,
  );
});

test('a zip that unpacks far larger than Electron, or with too many entries, is refused', async () => {
  await assert.rejects(check([{ name: 'big', content: 'x'.repeat(50) }], 10), /far more/u);
  const file = await zipFile(Array.from({ length: 5 }, (_, index) => ({ name: `f${index}`, content: '' })));
  await assert.rejects(listZipEntries(file, 4), /too many/u);
});

test('a file that is not a zip is refused', async () => {
  const file = join(await temporaryFolder(), 'not.zip');
  await writeFile(file, 'hello');
  await assert.rejects(listZipEntries(file, 100), /not a zip/u);
});

test("the node fuses are turned off and Electron's other fuses are left as they were", async () => {
  const framework = join(await temporaryFolder(), 'Electron Framework');
  await writeFile(framework, fakeFramework());
  assert.deepEqual(await readNodeFuses(framework), [[0x31, 0x31, 0x31]]);
  await disableNodeFuses(framework);
  assert.deepEqual(await readNodeFuses(framework), [[0x30, 0x30, 0x30]]);

  const bytes = await readFile(framework);
  const start = bytes.indexOf(SENTINEL) + SENTINEL.length + 2;
  assert.deepEqual(
    [...bytes.subarray(start, start + ELECTRON_42_WIRE.length)],
    [0x30, 0x30, 0x30, 0x30, 0x30, 0x30, 0x30, 0x31, 0x31],
  );
});

test('a removed fuse stays removed, and a binary without fuses is refused', async () => {
  const framework = join(await temporaryFolder(), 'Electron Framework');
  await writeFile(framework, fakeFramework([0x72, 0x30, 0x31, 0x31]));
  await disableNodeFuses(framework);
  assert.deepEqual(await readNodeFuses(framework), [[0x72, 0x30, 0x30]]);

  await writeFile(framework, 'no wire here');
  await assert.rejects(disableNodeFuses(framework), /fuses were not found/u);
  await writeFile(framework, fakeFramework([0x31, 0x30]));
  await assert.rejects(disableNodeFuses(framework), /fuses were not found/u);
});

test('the Linux sandbox is ready with user namespaces or a setuid chrome-sandbox, else gives one sudo command', () => {
  const sandbox = '/home/me/.local/share/logseq-ai/helper/runtime/electron-45.8.2/chrome-sandbox';
  assert.deepEqual(linuxSandboxState({ sandboxIsSetuidRoot: false, namespacesRestricted: false }, sandbox), {
    state: 'ready',
  });
  assert.deepEqual(linuxSandboxState({ sandboxIsSetuidRoot: true, namespacesRestricted: true }, sandbox), {
    state: 'ready',
  });
  assert.deepEqual(linuxSandboxState({ sandboxIsSetuidRoot: false, namespacesRestricted: true }, "/a b/it's/x"), {
    state: 'blocked',
    command: "sudo chown root:root '/a b/it'\\''s/x' && sudo chmod 4755 '/a b/it'\\''s/x'",
  });
});

test('one install at a time: a live holder keeps the lock, a dead one loses it', async () => {
  const file = join(await temporaryFolder(), 'install.lock');
  const release = await acquireInstallLock(file, { pid: 111, isAlive: () => true });
  await assert.rejects(acquireInstallLock(file, { pid: 222, isAlive: () => true }), /process 111/u);

  const takeOver = await acquireInstallLock(file, { pid: 333, isAlive: () => false });
  assert.equal(await readFile(file, 'utf8'), '333');
  await takeOver();
  await release();
});

test('the committed manifest pins one stable Electron with a fingerprint for every supported system', () => {
  assert.match(ELECTRON_MANIFEST.version, /^\d+\.\d+\.\d+$/u);
  for (const system of ['darwin-arm64', 'darwin-x64', 'win32-x64', 'win32-arm64', 'linux-x64', 'linux-arm64']) {
    const asset = ELECTRON_MANIFEST.assets[system];
    assert.ok(asset, system);
    assert.equal(asset.name, `electron-v${ELECTRON_MANIFEST.version}-${system}.zip`);
    assert.match(asset.sha256, SHA256);
    assert.ok(asset.size > 50_000_000, system);
  }
});
