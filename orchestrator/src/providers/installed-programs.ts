import { createHash } from 'node:crypto';
import { realpath, stat } from 'node:fs/promises';
import { isAbsolute, join } from 'node:path';
import type { ExtraSource, ExtraPrograms } from '../../../core/src/contracts/orchestrator-api.ts';
import { HAS_FILE_MODES, isExecutable, isWritableByOthers } from '../security/file-modes.ts';
import { appPrograms } from './app-programs.ts';
import { cliPrograms } from './cli-programs.ts';
import { EDITORS, PROGRAM_LABELS, SOURCE_ID_CHARS } from './installed-programs-constants.ts';
import { entries } from './program-candidates.ts';
import type { Candidate, ProgramName, SearchPlace } from './program-candidates.ts';

export type { SearchPlace } from './program-candidates.ts';

const EXTRA_SOURCE = /^extra-[a-f0-9]{20}$/u;
/** The extension folder's version, then the computer it was built for. */
const EXTENSION_FOLDERS: Readonly<Record<ProgramName, RegExp>> = {
  claude: /^anthropic\.claude-code-(\d+(?:\.\d+)+)(?:-([\w-]+))?$/iu,
  codex: /^openai\.chatgpt-(\d+(?:\.\d+)+)(?:-([\w-]+))?$/iu,
};
/** How the ChatGPT extension names its build folders. */
const CODEX_SYSTEMS: Partial<Record<NodeJS.Platform, string>> = { darwin: 'macos', win32: 'windows' };
const CODEX_PROCESSORS = new Map([
  ['x64', 'x86_64'],
  ['arm64', 'aarch64'],
]);

export function isExtraSource(value: unknown): value is ExtraSource {
  return typeof value === 'string' && EXTRA_SOURCE.test(value);
}

/** Where an extension keeps its program, inside the extension's own folder. */
function programInExtension(name: ProgramName, { platform, arch }: SearchPlace): string {
  const file = platform === 'win32' ? `${name}.exe` : name;
  if (name === 'claude') return join('resources/native-binary', file);

  return join('bin', `${CODEX_SYSTEMS[platform] ?? 'linux'}-${CODEX_PROCESSORS.get(arch) ?? arch}`, file);
}

async function editorPrograms(name: ProgramName, place: SearchPlace): Promise<Candidate[]> {
  const program = programInExtension(name, place);
  const builds = new Set([undefined, 'universal', `${place.platform}-${place.arch}`]);
  const groups = await Promise.all(
    Object.entries(EDITORS).map(async ([directory, editor]) => {
      const root = join(place.home, directory, 'extensions');
      const label = `${editor}${PROGRAM_LABELS.extensionSuffix}`;
      const found = (await entries(root)).flatMap((folder) => {
        const [, version, build] = EXTENSION_FOLDERS[name].exec(folder) ?? [];
        if (version === undefined || !builds.has(build)) return [];

        return [{ path: join(root, folder, program), version, label, key: `editor:${directory}` }];
      });
      return found.sort((first, second) => compareVersionsDescending(first.version, second.version));
    }),
  );
  return groups.flat();
}

/** The real file behind each safe candidate, or null for one that must not run. */
async function resolvePrograms(candidates: readonly Candidate[]): Promise<(string | null)[]> {
  return Promise.all(
    candidates.map(async ({ path }) =>
      isAbsolute(path) && (await isSafeProgram(path)) ? realpath(path).catch(() => null) : null,
    ),
  );
}

// Only return options from known locations. A saved identifier never becomes an executable path.
export async function additionalPrograms(
  name: ProgramName,
  place: SearchPlace,
  primary: readonly (string | null)[],
): Promise<ExtraPrograms> {
  const groups = await Promise.all([
    name === 'codex' ? appPrograms(place) : [],
    editorPrograms(name, place),
    cliPrograms(name, place),
  ]);
  const known = primary.filter((path): path is string => Boolean(path));
  const seen = new Set(await Promise.all(known.map((path) => realpath(path).catch(() => path))));
  const result: ExtraPrograms = {};
  const candidates = groups.flat();
  const resolved = await resolvePrograms(candidates);
  const keys = new Set<string>();
  candidates.forEach(({ path, label, key = path, version }, index) => {
    const target = resolved[index];
    if (!target || keys.has(key)) return;

    keys.add(key);
    if (seen.has(target)) return;

    seen.add(target);
    result[sourceId(name, key)] = { path, label, ...(version ? { version } : {}) };
  });
  return result;
}

function sourceId(name: ProgramName, key: string): ExtraSource {
  const hash = createHash('sha256').update(`${name}:${key}`).digest('hex');
  return `extra-${hash.slice(0, SOURCE_ID_CHARS)}`;
}

/** Highest first. Versions are dot-separated numbers: 26.51120.50957 beats 26.1117.41037. */
export function compareVersionsDescending(first: string, second: string): number {
  const firstParts = first.split('.').map(Number);
  const secondParts = second.split('.').map(Number);

  for (let index = 0; index < Math.max(firstParts.length, secondParts.length); index += 1) {
    const difference = (secondParts[index] ?? 0) - (firstParts[index] ?? 0);
    if (difference !== 0) return difference;
  }

  return 0;
}

/**
 * A program the orchestrator may start: a regular file (symlinks followed), executable, owned by you
 * or by root, and not writable by others, so another account can't swap what the orchestrator runs.
 */
export async function isSafeProgram(path: string): Promise<boolean> {
  try {
    const fileStats = await stat(path);
    if (!fileStats.isFile()) return false;
    if (!HAS_FILE_MODES) return true;
    if (!isExecutable(fileStats.mode) || isWritableByOthers(fileStats.mode)) return false;

    const userId = process.getuid?.();
    return userId === undefined || fileStats.uid === userId || fileStats.uid === 0;
  } catch {
    return false;
  }
}
