import { isAbsolute, join } from 'node:path';
import { pathDirectories } from '../runtime/program-lookup.ts';
import { HOME_BIN_DIRECTORIES, PROGRAM_LABELS, SYSTEM_BIN_DIRECTORIES } from './installed-programs-constants.ts';
import { entries, folderFrom } from './program-candidates.ts';
import type { Candidate, ProgramName, SearchPlace } from './program-candidates.ts';

const NODE_VERSION = /^v\d+\.\d+\.\d+$/u;
/** Extensions are listed on their own, and the WindowsApps aliases open the graphical apps. */
const NOT_A_CLI_FOLDER = /[\\/]extensions[\\/]|[\\/]WindowsApps[\\/]?$/iu;

/** The command-line programs in PATH and in the folders package managers install to. */
export async function cliPrograms(name: ProgramName, place: SearchPlace): Promise<Candidate[]> {
  const windows = place.platform === 'win32';
  const folders = new Set([
    ...pathDirectories(place.env.PATH, place.platform),
    ...systemFolders(place),
    ...HOME_BIN_DIRECTORIES.map((directory) => join(place.home, directory)),
    ...managerFolders(place),
    ...(await nvmFolders(place)),
    ...(windows ? windowsFolders(place) : []),
  ]);

  return [...folders]
    .filter((folder) => isAbsolute(folder) && !NOT_A_CLI_FOLDER.test(folder))
    .flatMap((folder) => [
      { path: join(folder, windows ? `${name}.exe` : name), label: `${PROGRAM_LABELS.cliPrefix}${folder}` },
      ...(windows ? npmPrograms(name, folder, place.arch) : []),
    ]);
}

function systemFolders({ platform, systemBinDirectories }: SearchPlace): readonly string[] {
  return (
    systemBinDirectories ?? (platform === 'darwin' || platform === 'linux' ? SYSTEM_BIN_DIRECTORIES[platform] : [])
  );
}

/** Folders that Volta, Bun, Homebrew, pnpm and npm name in the environment. */
function managerFolders({ env, platform }: SearchPlace): string[] {
  const npmPrefixes = [env.NPM_CONFIG_PREFIX, env.npm_config_prefix].filter(isFolder);
  return [
    ...[env.VOLTA_HOME, env.BUN_INSTALL, env.HOMEBREW_PREFIX].filter(isFolder).map(binOf),
    ...[env.PNPM_HOME].filter(isFolder),
    // npm puts programs next to its prefix on Windows and in its bin folder elsewhere.
    ...(platform === 'win32' ? npmPrefixes : npmPrefixes.map(binOf)),
  ];
}

function binOf(folder: string): string {
  return join(folder, 'bin');
}

function isFolder(path: string | undefined): path is string {
  return path !== undefined && isAbsolute(path);
}

async function nvmFolders({ env, home }: SearchPlace): Promise<string[]> {
  const versions = join(folderFrom(env.NVM_DIR, home, '.nvm'), 'versions/node');
  const names = await entries(versions);
  return names.filter((name) => NODE_VERSION.test(name)).map((name) => join(versions, name, 'bin'));
}

function windowsFolders({ env, home }: SearchPlace): string[] {
  return [
    join(folderFrom(env.APPDATA, home, 'AppData/Roaming'), 'npm'),
    join(folderFrom(env.LOCALAPPDATA, home, 'AppData/Local'), 'pnpm'),
    ...(env.NVM_SYMLINK ? [env.NVM_SYMLINK] : []),
    ...(env.ProgramData ? [join(env.ProgramData, 'chocolatey/bin')] : []),
  ];
}

/** npm's own command on Windows is a script, so look for the program inside the package. */
function npmPrograms(name: ProgramName, folder: string, arch: string): Candidate[] {
  const modules = join(folder, 'node_modules');
  const paths = name === 'codex' ? codexPackagePaths(modules, arch) : claudePackagePaths(modules, arch);
  return paths.map((path) => ({ path, label: PROGRAM_LABELS.npmCli }));
}

function codexPackagePaths(modules: string, arch: string): string[] {
  const triple = `${arch === 'arm64' ? 'aarch64' : 'x86_64'}-pc-windows-msvc`;
  const packages = ['codex', `codex-win32-${arch}`, `codex/node_modules/@openai/codex-win32-${arch}`];
  return packages.map((folder) => join(modules, '@openai', folder, 'vendor', triple, 'codex/codex.exe'));
}

function claudePackagePaths(modules: string, arch: string): string[] {
  const packages = [
    'claude-code',
    `claude-code-win32-${arch}`,
    `claude-code/node_modules/@anthropic-ai/claude-code-win32-${arch}`,
  ];
  return packages.map((folder) => join(modules, '@anthropic-ai', folder, 'claude.exe'));
}
