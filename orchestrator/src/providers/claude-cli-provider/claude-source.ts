import { execFile } from 'node:child_process';
import { homedir } from 'node:os';
import { readdir } from 'node:fs/promises';
import { join } from 'node:path';
import type {
  ExtraPrograms,
  ClaudeSource,
  ClaudeStatus,
  ClaudeInstallation,
} from '../../../../core/src/contracts/orchestrator-api.ts';
import { additionalPrograms, compareVersionsDescending, isSafeProgram, isExtraSource } from '../installed-programs.ts';
import { readBoolean, readRecord, readText } from '../../../../core/src/shared/field-readers.ts';
import { toBytes } from '../../../../core/src/shared/units.ts';
import { claudeDesktopFolders } from '../../runtime/claude-desktop-folders.ts';
import type { ClaudeDesktopPlace } from '../../runtime/claude-desktop-folders.ts';
import { createClaudeProcessEnvironment } from './toolless-claude.ts';

const RELEASE_FOLDER = /^\d+\.\d+\.\d+$/u;
const BUILD_FOLDER = /^[a-f0-9]{12}$/iu;
const VERSION_LINE = /^(\d+\.\d+\.\d+[\w.-]*)/u;
const PLAN_NAME = /^[a-z]{1,24}$/iu;
const STATUS_TIMEOUT_MS = 5_000;
const MAX_STATUS_BYTES = toBytes({ kibibytes: 64 });

type Programs = ExtraPrograms & { cli: string; desktop: string | null };

type VersionedProgram = { version: string; path: string };

async function subfolders(directory: string, pattern: RegExp): Promise<string[]> {
  const entries = await readdir(directory, { withFileTypes: true }).catch(() => []);
  return entries.filter((entry) => entry.isDirectory() && pattern.test(entry.name)).map((entry) => entry.name);
}

async function programsOfVersion(directory: string, version: string, platform: NodeJS.Platform) {
  if (platform !== 'darwin') {
    return [{ version, path: join(directory, platform === 'win32' ? 'claude.exe' : 'claude') }];
  }

  const builds = await subfolders(directory, BUILD_FOLDER);
  return builds.map((build) => ({ version, path: join(directory, build, 'claude.app/Contents/MacOS/claude') }));
}

async function versionedPrograms(folder: string, platform: NodeJS.Platform): Promise<VersionedProgram[]> {
  const root = join(folder, 'claude-code');
  const versions = await subfolders(root, RELEASE_FOLDER);
  const programs = await Promise.all(
    versions.map((version) => programsOfVersion(join(root, version), version, platform)),
  );
  return programs.flat();
}

export async function claudePrograms(
  cli: string,
  place: ClaudeDesktopPlace = { home: homedir(), platform: process.platform, env: process.env },
): Promise<Programs> {
  const primary = await desktopProgram(cli, place);
  const extras = await additionalPrograms('claude', { ...place, arch: process.arch }, [primary.desktop, cli]);
  return { ...primary, ...extras };
}

async function desktopProgram(cli: string, place: ClaudeDesktopPlace) {
  const folders = claudeDesktopFolders(place);

  if (place.platform === 'darwin') {
    const fixed = join(folders[0], 'claude-code-fixed/a/claude.app/Contents/MacOS/claude');
    if (await isSafeProgram(fixed)) return { cli, desktop: fixed };
  }

  const lists = await Promise.all(folders.map((folder) => versionedPrograms(folder, place.platform)));

  for (const candidate of lists.flat().sort((a, b) => compareVersionsDescending(a.version, b.version))) {
    if (await isSafeProgram(candidate.path)) return { cli, desktop: candidate.path };
  }

  return { cli, desktop: null };
}

export function chooseClaude(programs: Programs, picked: ClaudeSource | null, home = homedir()): ClaudeSource {
  if (picked) return picked;

  const standard = ['claude', 'claude.exe'].some((name) => programs.cli === join(home, '.local', 'bin', name));
  return programs.desktop && standard ? 'desktop' : 'cli';
}

export async function selectedClaude(cli: string, picked: ClaudeSource | null): Promise<string> {
  if (picked === 'cli') return cli;

  const programs = await claudePrograms(cli);
  const selected = chooseClaude(programs, picked);
  if (selected === 'cli') return cli;

  if (isExtraSource(selected)) {
    const option = programs[selected];
    if (!option) throw new Error('Selected Claude installation is unavailable. Choose another source in Engine.');

    return option.path;
  }

  if (!programs.desktop) throw new Error('Claude Desktop CLI unavailable. Select Standalone CLI in Engine.');

  return programs.desktop;
}

// A signed-out CLI may exit nonzero with a valid JSON status. Never forward raw account data.
function query(path: string, cwd: string, args: string[]): Promise<string> {
  return new Promise((resolve) => {
    execFile(
      path,
      args,
      {
        cwd,
        env: createClaudeProcessEnvironment(),
        timeout: STATUS_TIMEOUT_MS,
        maxBuffer: MAX_STATUS_BYTES,
        windowsHide: true,
      },
      (_, stdout) => resolve(stdout.trim()),
    );
  });
}

async function installation(path: string | null, cwd: string): Promise<ClaudeInstallation | null> {
  if (!path || !(await isSafeProgram(path))) return null;

  const version = VERSION_LINE.exec(await query(path, cwd, ['--version']))?.[1];
  return version ? { path, version } : { path };
}

export async function claudeStatus(
  programs: Programs,
  picked: ClaudeSource | null,
  cwd: string,
): Promise<ClaudeStatus> {
  const source = chooseClaude(programs, picked);
  const [desktop, cli] = await Promise.all([installation(programs.desktop, cwd), installation(programs.cli, cwd)]);
  const status: ClaudeStatus = { desktop, cli, source, signedIn: null };

  for (const key of Object.keys(programs).filter(isExtraSource)) {
    const option = programs[key];
    if (option) status[key] = option;
  }

  const active = status[source];
  if (!active) return status;

  return { ...status, ...(await signInStatus(active.path, cwd)) };
}

async function signInStatus(path: string, cwd: string): Promise<Pick<ClaudeStatus, 'signedIn' | 'plan'>> {
  const output = await query(path, cwd, ['auth', 'status', '--json']);

  try {
    const account = readRecord(JSON.parse(output));
    const signedIn = readBoolean(account.loggedIn) ?? null;
    const plan = readText(account.subscriptionType) ?? '';
    return { signedIn, ...(signedIn && PLAN_NAME.test(plan) ? { plan } : {}) };
  } catch {
    // Older releases can lack the JSON command. Leave the status unknown.
    return { signedIn: null };
  }
}
