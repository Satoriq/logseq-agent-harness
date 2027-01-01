/**
 * Makes the exact ZIP that Logseq Marketplace downloads from a GitHub release.
 *
 * We package an explicit allow-list rather than the whole repository: the shipped plugin needs
 * its built bundle, its staged Orchestrator runtime, and its user-invoked setup scripts—never source
 * tests, node_modules, local logs, or a developer's data files.
 */
import { createHash } from 'node:crypto';
import AdmZip from 'adm-zip';
import { cp, mkdir, readdir, readFile, rm, stat, writeFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { pathToFileURL } from 'node:url';

const scriptsDirectory = dirname(fileURLToPath(import.meta.url));
const pluginDirectory = resolve(scriptsDirectory, '..');
const repositoryDirectory = resolve(pluginDirectory, '..');
const releaseDirectory = resolve(pluginDirectory, 'release');
const packageDirectory = resolve(releaseDirectory, 'package');
const ACTIONS = ['start', 'setup', 'uninstall'];
const MACOS_SCRIPTS = ACTIONS.flatMap((action) => [
  `scripts/logseq-ai-${action}.command`,
  `scripts/logseq-ai-${action}.app/Contents/Info.plist`,
  `scripts/logseq-ai-${action}.app/Contents/MacOS/${action}-orchestrator`,
]);
/** Beside the two scripts a user runs: what those share, and what the panel's buttons open. */
const WINDOWS_SUPPORT = [
  'lib.ps1',
  'orchestrator.ps1',
  'run-in-background.ps1',
  'start-session.ps1',
  'launch-orchestrator.cmd',
  ...ACTIONS.flatMap((action) => [`logseq-ai-${action}.cmd`, `logseq-ai-${action}-terminal.cmd`]),
];
/** What the panel's buttons open on Linux, through a link. */
const LINUX_SUPPORT = ['start-session.sh', ...ACTIONS.map((action) => `logseq-ai-${action}.sh`)];
/** What the panel and the two apps leave beside an Orchestrator that was set up from this checkout. */
const SETUP_LEFTOVERS = ['orchestrator/pairing-request.json', 'orchestrator/setup-result.txt'];
const checkOnly = process.argv.includes('--check');
const readme = await readFile(resolve(repositoryDirectory, 'README.md'), 'utf8');
const previewPath = readme.match(/src="(plugin\/test\/ui\/visual\.spec\.ts-snapshots\/[\w.-]+\.png)"/u)?.[1];
expect(previewPath, 'README must contain the Marketplace preview image');

const packageJson = JSON.parse(await readFile(resolve(pluginDirectory, 'package.json'), 'utf8'));
const manifest = JSON.parse(await readFile(resolve(repositoryDirectory, 'marketplace', 'manifest.json'), 'utf8'));

function fail(message) {
  throw new Error(`release package: ${message}`);
}

function isRecord(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function expect(value, message) {
  if (!value) fail(message);
}

async function fileExists(path) {
  try {
    await stat(path);
    return true;
  } catch {
    return false;
  }
}

async function requireFiles(root, paths) {
  for (const relativePath of paths) {
    if (!(await fileExists(resolve(root, relativePath)))) fail(`missing required file: ${relativePath}`);
  }
}

function validateMetadata() {
  expect(isRecord(packageJson), 'package.json must be an object');
  expect(
    typeof packageJson.name === 'string' && /^[a-z0-9][a-z0-9-]*$/.test(packageJson.name),
    'package name must be lowercase with hyphens',
  );
  expect(
    typeof packageJson.version === 'string' && /^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/.test(packageJson.version),
    'version must be valid SemVer',
  );
  expect(packageJson.main === 'index.html', 'main must point to index.html');
  expect(isRecord(packageJson.logseq), 'missing logseq metadata');
  // Existing settings and graph properties are scoped to the original Logseq ID.
  expect(packageJson.logseq.id === 'logseq-agent-harness', 'keep the installed plugin ID stable');
  expect(packageJson.logseq.effect === true, 'effect must stay true: the panel intentionally uses Logseq host UI');
  expect(
    packageJson.logseq.supportsDB === true && packageJson.logseq.supportsDBOnly === true,
    'the package must declare DB-only support',
  );
  expect(
    packageJson.repository?.url === 'https://github.com/Satoriq/logseq-agent-harness.git',
    'repository URL is not the public source repository',
  );

  expect(isRecord(manifest), 'marketplace/manifest.json must be an object');
  expect(manifest.title === packageJson.logseq.title, 'marketplace and plugin titles must match');
  expect(manifest.description === packageJson.description, 'marketplace and plugin descriptions must match');
  expect(
    manifest.repo === 'Satoriq/logseq-agent-harness',
    'marketplace manifest repo does not match package repository',
  );
  expect(manifest.effect === true, 'marketplace manifest must disclose effect mode');
  expect(
    manifest.supportsDB === true && manifest.supportsDBOnly === true,
    'marketplace manifest must declare DB-only support',
  );
  expect(manifest.web === false, 'marketplace manifest must not advertise unsupported web usage');

  const tag = process.env.GITHUB_REF_NAME;
  if (tag?.startsWith('v'))
    expect(tag === `v${packageJson.version}`, `tag ${tag} does not match package version ${packageJson.version}`);
}

async function validateInputs() {
  validateMetadata();
  const roots = [
    repositoryDirectory,
    repositoryDirectory.replaceAll('\\', '/'),
    pathToFileURL(repositoryDirectory).href,
  ];
  for (const directory of ['build', 'helper']) {
    const root = resolve(pluginDirectory, directory);
    for (const file of await readdir(root, { recursive: true })) {
      if (!/\.m?js$/u.test(file)) continue;
      const source = await readFile(resolve(root, file), 'utf8');
      expect(
        !roots.some((path) => source.includes(path)) && !/file:\/\/\/(?:[a-z]:\/)?(?:Users|home)\//iu.test(source),
        `local build path in ${directory}/${file}`,
      );
    }
  }
  await requireFiles(repositoryDirectory, ['README.md', 'LICENSE', 'marketplace/manifest.json', previewPath]);
  await requireFiles(pluginDirectory, [
    'index.html',
    'package.json',
    'icon.svg',
    'build/index.js',
    'build/THIRD_PARTY_NOTICES.txt',
    'orchestrator/bin/logseq-ai-orchestrator.ts',
    'core/src/contracts/graph-port.ts',
    'scripts/install-macos.sh',
    'scripts/orchestrator.sh',
    'scripts/run-in-background.sh',
    ...MACOS_SCRIPTS,
    'scripts/uninstall-macos.sh',
    'scripts/install-linux.sh',
    'scripts/uninstall-linux.sh',
    'scripts/install-windows.ps1',
    'scripts/uninstall-windows.ps1',
    ...[...WINDOWS_SUPPORT, ...LINUX_SUPPORT].map((file) => `scripts/${file}`),
    'orchestrator/scripts/make-logseq-launcher-macos.sh',
    'orchestrator/scripts/helper-loader.cjs',
    'helper/main.js',
    'helper/preload.js',
    'helper/renderer/renderer.js',
  ]);
}

function artifactName() {
  return `${packageJson.name}-${packageJson.version}.zip`;
}

async function createPackage() {
  await rm(releaseDirectory, { recursive: true, force: true });
  await mkdir(packageDirectory, { recursive: true });
  for (const file of ['index.html', 'package.json', 'icon.svg']) {
    await cp(resolve(pluginDirectory, file), resolve(packageDirectory, file));
  }
  await writeFile(resolve(packageDirectory, 'README.md'), readme.replace(previewPath, 'preview.png'));
  await cp(resolve(repositoryDirectory, previewPath), resolve(packageDirectory, 'preview.png'));
  await cp(resolve(repositoryDirectory, 'LICENSE'), resolve(packageDirectory, 'LICENSE'));
  for (const directory of ['build', 'orchestrator', 'core', 'helper']) {
    await cp(resolve(pluginDirectory, directory), resolve(packageDirectory, directory), { recursive: true });
  }
  await mkdir(resolve(packageDirectory, 'scripts'), { recursive: true });
  for (const script of [
    'README.md',
    'lib.sh',
    'install-macos.sh',
    'orchestrator.sh',
    'run-in-background.sh',
    ...ACTIONS.flatMap((action) => [`logseq-ai-${action}.app`, `logseq-ai-${action}.command`]),
    'uninstall-macos.sh',
    'install-linux.sh',
    'uninstall-linux.sh',
    'install-windows.ps1',
    'uninstall-windows.ps1',
    ...WINDOWS_SUPPORT,
    ...LINUX_SUPPORT,
  ]) {
    await cp(resolve(scriptsDirectory, script), resolve(packageDirectory, 'scripts', script), { recursive: true });
  }

  const artifact = resolve(releaseDirectory, artifactName());
  const zip = new AdmZip();
  for (const file of await readdir(packageDirectory, { recursive: true, withFileTypes: true })) {
    if (!file.isFile()) continue;
    const path = resolve(file.parentPath, file.name);
    const name = path.slice(packageDirectory.length + 1).replaceAll('\\', '/');
    const executable = /(?:\.sh|\.command|\/Contents\/MacOS\/[^/]+)$/u.test(name);
    const entry = zip.addFile(name, await readFile(path), '', executable ? 0o755 : 0o644);
    // Mark Unix permissions even when packaging on Windows.
    entry.header.made = 0x0314;
  }
  await writeFile(artifact, zip.toBuffer());
  const entries = new AdmZip(artifact).getEntries().map((entry) => entry.entryName);
  for (const required of [
    'index.html',
    'package.json',
    'README.md',
    'LICENSE',
    'icon.svg',
    'preview.png',
    'build/index.js',
    'build/THIRD_PARTY_NOTICES.txt',
    'orchestrator/bin/logseq-ai-orchestrator.ts',
    'core/src/contracts/graph-port.ts',
    'helper/main.js',
    'helper/preload.js',
    'helper/renderer/renderer.js',
    ...MACOS_SCRIPTS,
    ...[...WINDOWS_SUPPORT, ...LINUX_SUPPORT].map((file) => `scripts/${file}`),
  ]) {
    expect(entries.includes(required), `release ZIP is missing ${required}`);
  }
  expect(
    !entries.some(
      (entry) =>
        entry.includes('node_modules/') ||
        entry.includes('/test/') ||
        entry.startsWith('test/') ||
        entry.endsWith('.DS_Store') ||
        entry === 'scripts/package-release.mjs' ||
        entry === 'scripts/stage-orchestrator.mjs' ||
        SETUP_LEFTOVERS.includes(entry),
    ),
    'release ZIP contains development-only files',
  );

  const hash = createHash('sha256')
    .update(await readFile(artifact))
    .digest('hex');
  const checksum = resolve(releaseDirectory, `${artifactName()}.sha256`);
  await writeFile(checksum, `${hash}  ${artifactName()}\n`);
  process.stdout.write(`Created ${artifact}\nCreated ${checksum}\n`);
}

await validateInputs();
if (checkOnly) {
  process.stdout.write('Release metadata and staged runtime are valid.\n');
} else {
  await createPackage();
}
