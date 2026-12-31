import assert from 'node:assert/strict';
import * as nodeFileSystem from 'node:fs/promises';
import { access, mkdir, mkdtemp, readdir, readFile, stat, writeFile } from 'node:fs/promises';
import type { IncomingMessage } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Readable } from 'node:stream';
import { after, test } from 'node:test';
import { downloadAsset } from '../src/runtime/pinned-archive/download-asset.ts';
import { readNodeFuses } from '../src/automation/helper-app/electron-fuses.ts';
import { createHelperApp, HELPER_LOADER_SCRIPT } from '../src/automation/helper-app/index.ts';
import type { HelperAppDeps, HelperProgress } from '../src/automation/helper-app/types.ts';
import { helperAppReply } from '../src/http/helper-app-route.ts';
import { HttpError } from '../src/http/http-error.ts';
import { archiveSafeFileSystem } from '../src/runtime/logseq-runtime.ts';
import { buildZip, fakeTools, manifestFor, serveDownloads } from './fixtures/fake-electron.ts';
import type { DownloadServer } from './fixtures/fake-electron.ts';

const ZIP = buildZip([{ name: 'Electron.app/Contents/MacOS/Electron', content: 'binary' }]);
const OTHER_ZIP = buildZip([{ name: 'Electron.app/Contents/MacOS/Electron', content: 'binarY' }]); // same size, other bytes
const MAC_ASSET = 'electron-v45.8.2-darwin-arm64.zip';
const WINDOWS_ASSET = 'electron-v45.8.2-win32-x64.zip';
const HELPER_MAIN = '/plugin/helper/main.js';
const ORCHESTRATOR_URL = 'http://127.0.0.1:8765';
const OWNER_ONLY = 0o600;
const PERMISSION_BITS = 0o777;

const server: DownloadServer = await serveDownloads({
  [`/v45.8.2/${MAC_ASSET}`]: ZIP,
  [`/v45.8.2/${WINDOWS_ASSET}`]: ZIP,
  [`/wrong/v45.8.2/${MAC_ASSET}`]: OTHER_ZIP,
});
after(() => server.close());

async function exists(path: string): Promise<boolean> {
  return access(path).then(
    () => true,
    () => false,
  );
}

type Setup = { dependencies: HelperAppDeps; calls: ReturnType<typeof fakeTools>['calls']; root: string; home: string };

async function setup(overrides: Partial<HelperAppDeps> & { failing?: string[] } = {}): Promise<Setup> {
  const root = await mkdtemp(join(tmpdir(), 'lsai-helper-data-'));
  const home = await mkdtemp(join(tmpdir(), 'lsai-helper-home-'));
  const platform = overrides.platform ?? 'darwin';
  const system = `${platform}-${platform === 'darwin' ? 'arm64' : 'x64'}`;
  const { runTool, calls } = fakeTools(platform, overrides.failing);
  const dependencies: HelperAppDeps = {
    platform,
    arch: system.split('-')[1] ?? 'x64',
    home,
    dataRoot: root,
    helperMain: HELPER_MAIN,
    orchestratorUrl: ORCHESTRATOR_URL,
    loaderScript: HELPER_LOADER_SCRIPT,
    manifest: manifestFor(ZIP, system),
    downloadBase: server.base,
    fetch: globalThis.fetch,
    runTool,
    ...overrides,
  };
  return { dependencies, calls, root, home };
}

test('a download that matches the pin is kept; a different one is deleted and stops the install', async () => {
  const folder = await mkdtemp(join(tmpdir(), 'lsai-download-'));
  const asset = manifestFor(ZIP).assets['darwin-arm64'];
  assert.ok(asset);
  const seen: number[] = [];
  const request = {
    product: 'Electron',
    asset,
    fetch: globalThis.fetch,
    timeoutMs: 10_000,
    onBytes: (bytes: number) => seen.push(bytes),
  };

  await downloadAsset({ ...request, url: `${server.base}/v45.8.2/${MAC_ASSET}`, file: join(folder, 'ok.zip') });
  assert.deepEqual(await readFile(join(folder, 'ok.zip')), ZIP);
  assert.equal(seen.at(-1), ZIP.length);

  const changed = join(folder, 'changed.zip');
  await assert.rejects(
    downloadAsset({ ...request, url: `${server.base}/wrong/v45.8.2/${MAC_ASSET}`, file: changed }),
    /fingerprint/u,
  );
  assert.equal(await exists(changed), false);

  const missing = join(folder, 'missing.zip');
  await assert.rejects(downloadAsset({ ...request, url: `${server.base}/nothing`, file: missing }), /HTTP 404/u);
  assert.equal(await exists(missing), false);
});

test('a download larger than the pin stops as soon as it passes the pinned size', async () => {
  const folder = await mkdtemp(join(tmpdir(), 'lsai-download-'));
  const asset = { ...manifestFor(ZIP).assets['darwin-arm64'], size: 10 } as {
    name: string;
    size: number;
    sha256: string;
  };
  const file = join(folder, 'big.zip');
  await assert.rejects(
    downloadAsset({
      product: 'Electron',
      asset,
      url: `${server.base}/v45.8.2/${MAC_ASSET}`,
      file,
      fetch: globalThis.fetch,
      timeoutMs: 10_000,
      onBytes: () => undefined,
    }),
    /bytes, but the pinned Electron has 10/u,
  );
  assert.equal(await exists(file), false);
});

test('on macOS the install builds "Logseq AI.app": named, node fuses off, loader in place, signed and verified', async () => {
  const { dependencies, calls, root, home } = await setup();
  const phases: string[] = [];
  const status = await createHelperApp(dependencies).install((progress: HelperProgress) => {
    if (phases.at(-1) !== progress.phase) phases.push(progress.phase);
  });

  const app = join(home, 'Applications', 'Logseq AI.app');
  assert.deepEqual(phases, ['downloading', 'checking', 'extracting', 'assembling', 'finished']);
  assert.equal(status.installed, true);
  assert.equal(status.version, '45.8.2');
  assert.equal(status.path, app);
  assert.equal(status.updateAvailable, false);

  const plutil = calls.filter((call) => call.program === '/usr/bin/plutil').map((call) => call.args.slice(0, 4));
  assert.deepEqual(plutil, [
    ['-replace', 'CFBundleName', '-string', 'Logseq AI'],
    ['-replace', 'CFBundleDisplayName', '-string', 'Logseq AI'],
    ['-replace', 'CFBundleIdentifier', '-string', 'local.logseq-ai.helper'],
    [
      '-replace',
      'NSMicrophoneUsageDescription',
      '-string',
      'Logseq AI uses the microphone only while you dictate into the chat.',
    ],
    ['-replace', 'LSUIElement', '-bool', 'YES'],
  ]);
  const codesign = calls.filter((call) => call.program === '/usr/bin/codesign').map((call) => call.args.slice(0, -1));
  assert.deepEqual(codesign, [
    ['--force', '--deep', '--sign', '-'],
    ['--verify', '--deep', '--strict'],
  ]);
  assert.equal(
    calls.some((call) => call.args.includes('--options') || call.args.includes('runtime')),
    false,
  );

  const framework = join(app, 'Contents', 'Frameworks', 'Electron Framework.framework', 'Electron Framework');
  assert.deepEqual(await readNodeFuses(framework), [[0x30, 0x30, 0x30]]);
  const resources = join(app, 'Contents', 'Resources');
  assert.equal(await exists(join(resources, 'default_app.asar')), false);
  assert.equal(
    await readFile(join(resources, 'app', 'loader.js'), 'utf8'),
    await readFile(HELPER_LOADER_SCRIPT, 'utf8'),
  );
  const packageJson = JSON.parse(await readFile(join(resources, 'app', 'package.json'), 'utf8')) as Record<
    string,
    string
  >;
  assert.equal(packageJson.productName, 'Logseq AI');
  assert.equal(packageJson.main, 'loader.js');

  const locationFile = join(root, 'helper', 'helper-location.json');
  assert.deepEqual(JSON.parse(await readFile(join(resources, 'app', 'loader.json'), 'utf8')), { locationFile });
  const tokenFile = join(root, 'helper', 'helper-token.json');
  assert.deepEqual(JSON.parse(await readFile(locationFile, 'utf8')), {
    main: HELPER_MAIN,
    orchestratorUrl: ORCHESTRATOR_URL,
    tokenFile,
    settingsFile: join(root, 'helper', 'helper-settings.json'),
  });
  assert.equal((await stat(locationFile)).mode & PERMISSION_BITS, OWNER_ONLY);
  assert.equal((await stat(tokenFile)).mode & PERMISSION_BITS, OWNER_ONLY);
  assert.deepEqual((await readdir(join(root, 'helper'))).sort(), [
    'helper-location.json',
    'helper-token.json',
    'install.json',
  ]);
});

test('on Windows electron.exe stays the official file and only the loader is added beside it', async () => {
  const { dependencies, calls, root } = await setup({ platform: 'win32' });
  const status = await createHelperApp(dependencies).install();
  const runtime = join(root, 'helper', 'runtime', 'electron-45.8.2');

  assert.equal(status.path, runtime);
  assert.equal(await readFile(join(runtime, 'electron.exe'), 'utf8'), 'official exe');
  assert.equal(await exists(join(runtime, 'resources', 'app', 'loader.js')), true);
  assert.equal(await exists(join(runtime, 'resources', 'default_app.asar')), false);
  assert.deepEqual(
    calls.map((call) => call.args[0]),
    ['-xf'],
  );
  assert.ok(calls[0]?.program.endsWith('tar.exe'));
});

test('a download that does not match the pin installs nothing and leaves no files behind', async () => {
  const { dependencies, calls, root, home } = await setup({ downloadBase: `${server.base}/wrong` });
  const helper = createHelperApp(dependencies);
  await assert.rejects(helper.install(), /fingerprint/u);

  const status = await helper.status();
  assert.equal(status.installed, false);
  assert.equal(status.progress?.phase, 'failed');
  assert.match(status.progress?.error ?? '', /fingerprint/u);
  assert.deepEqual(calls, []);
  assert.deepEqual(await readdir(join(root, 'helper')), []);
  assert.equal(await exists(join(home, 'Applications')), false);
});

test('a failing signature check installs nothing', async () => {
  const { dependencies, home } = await setup({ failing: ['codesign'] });
  await assert.rejects(createHelperApp(dependencies).install(), /codesign failed/u);
  assert.equal(await exists(join(home, 'Applications', 'Logseq AI.app')), false);
});

test('a second install while one runs joins it: one download, one build', async () => {
  const { dependencies, calls } = await setup();
  const before = server.requests.length;
  const helper = createHelperApp(dependencies);
  const [first, second] = await Promise.all([helper.install(), helper.install()]);

  assert.deepEqual(first, second);
  assert.equal(server.requests.length - before, 1);
  assert.equal(calls.filter((call) => call.program === '/usr/bin/ditto').length, 1);
});

test('an install in another process blocks this one and its files are left alone', async () => {
  const { dependencies, root } = await setup();
  await mkdir(join(root, 'helper', 'downloads'), { recursive: true });
  await writeFile(join(root, 'helper', 'downloads', 'theirs.zip'), 'in progress');
  await writeFile(join(root, 'helper', 'install.lock'), String(process.ppid));

  const helper = createHelperApp(dependencies);
  await assert.rejects(helper.install(), /already running/u);
  assert.equal((await helper.status()).progress?.phase, 'failed');
  assert.equal(await readFile(join(root, 'helper', 'downloads', 'theirs.zip'), 'utf8'), 'in progress');
});

test('remove deletes the app and the runtime files, and a newer pin offers an update', async () => {
  const { dependencies, home } = await setup();
  await createHelperApp(dependencies).install();

  const newer = createHelperApp({ ...dependencies, manifest: { ...dependencies.manifest, version: '46.0.0' } });
  assert.equal((await newer.status()).updateAvailable, true);

  const status = await newer.remove();
  assert.equal(status.installed, false);
  assert.equal(await exists(join(home, 'Applications', 'Logseq AI.app')), false);
});

test("after a plugin update moves the helper's files, the location file follows them", async () => {
  const { dependencies, root } = await setup();
  await createHelperApp(dependencies).install();
  await createHelperApp({
    ...dependencies,
    helperMain: '/new/plugin/helper/main.js',
    orchestratorUrl: 'http://127.0.0.1:9000',
  }).prepare();
  const location = JSON.parse(await readFile(join(root, 'helper', 'helper-location.json'), 'utf8')) as Record<
    string,
    string
  >;
  assert.equal(location.main, '/new/plugin/helper/main.js');
  assert.equal(location.orchestratorUrl, 'http://127.0.0.1:9000');
});

test('the helper token is kept across restarts, renewed on request and deleted with the app; settings stay', async () => {
  const { dependencies, root } = await setup();
  const helper = createHelperApp(dependencies);
  await helper.install();
  const tokenFile = join(root, 'helper', 'helper-token.json');
  const first = (JSON.parse(await readFile(tokenFile, 'utf8')) as { token: string }).token;
  assert.equal(await helper.matchesToken(first), true);
  assert.equal(await helper.matchesToken('x'.repeat(43)), false);

  // Another process (the CLI) wrote the token: the Orchestrator reads it on the first mismatch.
  const restarted = createHelperApp(dependencies);
  assert.equal(await restarted.matchesToken(first), true);

  await helper.renewToken();
  assert.equal(await helper.matchesToken(first), false);

  await helper.saveSettings({
    ...{ autoStart: false, shortcut: 'Alt+Space', voiceShortcut: '', shortcutCombination: true },
    ...{ idleOpacity: 60, alwaysOnTop: false },
  });
  await helper.remove();
  assert.equal(await exists(tokenFile), false);
  assert.deepEqual(await createHelperApp(dependencies).settings(), {
    autoStart: false,
    shortcut: 'Alt+Space',
    voiceShortcut: '',
    shortcutCombination: true,
    idleOpacity: 60,
    alwaysOnTop: false,
  });
});

test('a system without a pinned Electron says so and installs nothing', async () => {
  const { dependencies } = await setup({ platform: 'freebsd' });
  const helper = createHelperApp(dependencies);
  assert.equal((await helper.status()).supported, false);
  await assert.rejects(helper.install(), /no pinned Electron for freebsd-x64/u);
});

function jsonRequest(body: unknown): IncomingMessage {
  const request = Readable.from([Buffer.from(JSON.stringify(body))]);
  return Object.assign(request, {
    headers: Object.fromEntries([['content-type', 'application/json']]),
  }) as unknown as IncomingMessage;
}

function httpStatus(expected: number, message: RegExp): (error: unknown) => boolean {
  return (error) => error instanceof HttpError && error.status === expected && message.test(error.message);
}

test('the route needs "confirm": true and a known action, and starts the install without waiting for it', async () => {
  const { dependencies } = await setup();
  const helper = createHelperApp(dependencies);
  const reply = (method: string, body: unknown) =>
    helperAppReply({ method, request: jsonRequest(body), helper, audit: undefined });

  await assert.rejects(
    helperAppReply({ method: 'GET', request: jsonRequest({}), helper: undefined, audit: undefined }),
    httpStatus(404, /unavailable/u),
  );
  await assert.rejects(reply('POST', { action: 'install' }), httpStatus(400, /confirm/u));
  await assert.rejects(reply('POST', { action: 'download', confirm: true }), httpStatus(400, /install, remove/u));
  assert.equal((await reply('GET', {})).body.helper.installed, false);

  const started = await reply('POST', { action: 'install', confirm: true });
  assert.equal(started.status, 202);
  // The answer already shows the install running, so the panel starts following it.
  assert.equal(started.body.helper.progress?.phase, 'downloading');
  const finished = await helper.install();
  assert.equal(finished.installed, true);

  const removed = await reply('POST', { action: 'remove', confirm: true });
  assert.equal(removed.status, 200);
  assert.equal(removed.body.helper.installed, false);
});

test("the installer uses Electron's archive-blind fs on Logseq's runtime, where node:fs opens .asar files as folders", () => {
  assert.equal(archiveSafeFileSystem({ ...process.versions, electron: undefined }), nodeFileSystem);
  // Plain Node has no original-fs, so asking for it here proves the Electron branch loads it.
  assert.throws(() => archiveSafeFileSystem({ ...process.versions, electron: '42.0.0' }), { code: 'MODULE_NOT_FOUND' });
});
