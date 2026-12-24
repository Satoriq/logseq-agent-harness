import { isAbsolute, join } from 'node:path';

/** Where Claude Desktop keeps its settings and its own copy of Claude Code. */

export type ClaudeDesktopPlace = { home: string; platform: NodeJS.Platform; env: NodeJS.ProcessEnv };

const APP_FOLDER = 'Claude';
/** The names Windows gives the packaged (MSIX and Microsoft Store) versions. */
const WINDOWS_PACKAGES = ['Claude_pzs8sxrjxfjjc', 'AnthropicPBC.Claude_fnn82j28hfe8t'] as const;
/** Newer packaged versions keep their data here, in a folder named after the package. */
const WINDOWS_DATA_FOLDER = 'Claude-Data';

function folderOf(value: string | undefined, home: string, fallback: string): string {
  return value !== undefined && isAbsolute(value) ? value : join(home, fallback);
}

/**
 * Every folder this system's versions may use, the usual one first. Windows has several: which one an installed
 * version reads depends on how and when it was installed, and Anthropic does not document it
 * (anthropics/claude-code issue 26073).
 */
export function claudeDesktopFolders({ home, platform, env }: ClaudeDesktopPlace): [string, ...string[]] {
  if (platform === 'darwin') return [join(home, 'Library', 'Application Support', APP_FOLDER)];
  if (platform !== 'win32') return [join(folderOf(env.XDG_CONFIG_HOME, home, '.config'), APP_FOLDER)];

  const local = folderOf(env.LOCALAPPDATA, home, 'AppData/Local');
  return [
    join(folderOf(env.APPDATA, home, 'AppData/Roaming'), APP_FOLDER),
    ...WINDOWS_PACKAGES.flatMap((name) => [
      join(local, 'Packages', name, 'LocalCache', 'Roaming', APP_FOLDER),
      join(local, WINDOWS_DATA_FOLDER, name),
    ]),
  ];
}
