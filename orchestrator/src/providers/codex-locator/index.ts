import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { readFile } from 'node:fs/promises';
import { isAbsolute, join } from 'node:path';
import type { ExtraPrograms, ExtraSource } from '../../../../core/src/contracts/orchestrator-api.ts';
import { readRecord, readText } from '../../../../core/src/shared/field-readers.ts';
import { PROGRAM_LABELS } from '../installed-programs-constants.ts';
import type { CodexInstallation, CodexLocations, CodexSource, CodexStatus, LocateCodexOptions } from './types.ts';
import { additionalPrograms, compareVersionsDescending, isSafeProgram, isExtraSource } from '../installed-programs.ts';
export { compareVersionsDescending, isSafeProgram } from '../installed-programs.ts';

type FoundProgram = NonNullable<ExtraPrograms[ExtraSource]>;

const PLIST_TIMEOUT_MS = 1_000;
const PACKAGE_VERSION = /^[\w.-]+$/u;
/** The CLI inside the ChatGPT app, with the app's Contents folder captured. */
const CHATGPT_APP_CODEX = /^(.+\/ChatGPT\.app\/Contents)\/Resources\/codex-cli\/bin\/codex$/u;
const CHATGPT_EXTENSION_PATH = /[\\/]extensions[\\/]openai\.chatgpt-[^\\/]+[\\/]/;

export type { CodexInstallation, CodexLocations, CodexSource, CodexStatus, LocateCodexOptions } from './types.ts';

const DEFAULT_SYSTEM_BIN_DIRECTORIES = ['/opt/homebrew/bin', '/usr/local/bin'] as const;

export function isCodexSource(value: unknown): value is CodexSource {
  return value === 'extension' || value === 'cli' || isExtraSource(value);
}

/** True for anything inside a ChatGPT extension folder: that copy is the extension's, not the CLI. */
export function isInsideChatGptExtension(path: string): boolean {
  return CHATGPT_EXTENSION_PATH.test(path);
}

/** The CLI's own version, from the package file the ChatGPT app ships next to it. */
async function packageVersion(contents: string): Promise<string | undefined> {
  const file = join(contents, 'Resources/codex-cli/codex-package.json');

  try {
    const version = readText(readRecord(JSON.parse(await readFile(file, 'utf8'))).version) ?? '';
    return PACKAGE_VERSION.test(version) ? version : undefined;
  } catch {
    return undefined;
  }
}

async function macAppVersion(contents: string): Promise<string | undefined> {
  if (process.platform !== 'darwin') return undefined;

  const query = ['-extract', 'CFBundleShortVersionString', 'raw', join(contents, 'Info.plist')];
  return promisify(execFile)('/usr/bin/plutil', query, { timeout: PLIST_TIMEOUT_MS })
    .then(({ stdout }) => stdout.trim())
    .catch(() => undefined);
}

async function appVersions(path: string): Promise<Partial<CodexInstallation>> {
  const contents = CHATGPT_APP_CODEX.exec(path)?.[1];
  if (!contents) return {};

  const [version, appVersion] = await Promise.all([packageVersion(contents), macAppVersion(contents)]);
  return { ...(version ? { version } : {}), ...(appVersion ? { appVersion } : {}) };
}

/** config.json's codexBin, when it is a program the Orchestrator may run and not the extension's own copy. */
async function configuredProgram(path: string | undefined): Promise<string | null> {
  if (!path || !isAbsolute(path) || isInsideChatGptExtension(path)) return null;

  return (await isSafeProgram(path)) ? path : null;
}

function newestExtension(found: readonly FoundProgram[]): CodexInstallation | null {
  const [editor] = found
    .filter((item) => item.label.endsWith(PROGRAM_LABELS.extensionSuffix))
    .sort((first, second) => compareVersionsDescending(first.version ?? '0', second.version ?? '0'));
  return editor ? { path: editor.path, version: editor.version } : null;
}

async function standaloneCli(
  configured: string | null,
  found: readonly FoundProgram[],
): Promise<CodexInstallation | null> {
  if (configured) return { path: configured, configured: true, ...(await appVersions(configured)) };

  const standalone = found.find(
    ({ label }) => label.startsWith(PROGRAM_LABELS.cliPrefix) || label === PROGRAM_LABELS.npmCli,
  );
  return standalone ? { path: standalone.path } : null;
}

export async function locateCodex(options: LocateCodexOptions): Promise<CodexLocations> {
  const platform = options.platform ?? process.platform;
  const env = { ...(options.systemBinDirectories ? {} : process.env), PATH: options.pathVariable };
  const configured = await configuredProgram(options.configuredBin);
  const extras = await additionalPrograms('codex', { ...options, platform, env }, [configured]);
  const found = Object.values(extras).filter((item) => item !== undefined);

  for (const item of found) {
    if (item.label === PROGRAM_LABELS.chatGptApp) Object.assign(item, await appVersions(item.path));
  }

  return { ...extras, extension: newestExtension(found), cli: await standaloneCli(configured, found) };
}

/** Homebrew first when it's installed: npm's global folder is often root-owned on a Mac. */
export async function codexInstallCommands(
  systemBinDirectories: readonly string[] = DEFAULT_SYSTEM_BIN_DIRECTORIES,
  platform: NodeJS.Platform = process.platform,
): Promise<string[]> {
  const npm = 'npm install -g @openai/codex';
  const brew = 'brew install --cask codex';
  if (platform !== 'darwin') return [npm];

  for (const directory of systemBinDirectories) {
    if (await isSafeProgram(join(directory, 'brew'))) return [brew, npm];
  }

  return [npm, brew];
}

function defaultSource({ cli, extension }: CodexLocations): CodexSource {
  if (cli?.configured) return 'cli';

  return cli && !extension ? 'cli' : 'extension';
}

/** The named place that already shows this program, or null. */
function namedSource({ extension, cli }: CodexLocations, path: string): 'extension' | 'cli' | null {
  if (path === extension?.path) return 'extension';

  return path === cli?.path ? 'cli' : null;
}

/** Lists a program once: an extra source that is also the extension or the CLI joins that entry. */
function mergeSources(locations: CodexLocations, picked: CodexSource | null) {
  const choices = { ...locations };
  let source = picked;

  for (const id of Object.keys(choices).filter(isExtraSource)) {
    const candidate = choices[id];
    const name = candidate ? namedSource(locations, candidate.path) : null;
    if (!candidate || !name) continue;

    choices[name] = { ...choices[name], ...candidate, id };
    if (picked === id) source = name;

    delete choices[id];
  }

  return { choices, source };
}

/**
 * The source you picked. Until you pick: a CLI path set in config.json, else the extension when
 * it's there, else a CLI found on PATH.
 */
export function chooseCodex(locations: CodexLocations, picked: CodexSource | null, install: string[]): CodexStatus {
  const { choices, source: merged } = mergeSources(locations, picked);
  const source = merged ?? automaticSource(locations, Object.keys(choices).find(isExtraSource));
  return { source, picked: picked !== null, path: locations[source]?.path ?? null, ...choices, install };
}

function automaticSource(locations: CodexLocations, extra: CodexSource | undefined): CodexSource {
  const hasNamed = Boolean(locations.cli ?? locations.extension);
  return !hasNamed && extra ? extra : defaultSource(locations);
}
