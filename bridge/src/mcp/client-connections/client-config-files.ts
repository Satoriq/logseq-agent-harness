import { access } from 'node:fs/promises';
import { dirname, isAbsolute, join } from 'node:path';
import { claudeDesktopFolders } from '../../runtime/claude-desktop-folders.ts';
import type { ConfiguredClientName } from './types.ts';

/** `env` is what may move an app's folder, such as `APPDATA`; without it only the home folder counts. */
export type ClientPlace = { home: string; platform?: NodeJS.Platform; env?: NodeJS.ProcessEnv };

const CLAUDE_DESKTOP_CONFIG = 'claude_desktop_config.json';
const CODEX_FOLDER = '.codex';
const CODEX_CONFIG = 'config.toml';

function possibleFiles(client: ConfiguredClientName, place: ClientPlace): [string, ...string[]] {
  const { home, platform = process.platform, env = {} } = place;

  if (client === 'codex') {
    const folder = env.CODEX_HOME && isAbsolute(env.CODEX_HOME) ? env.CODEX_HOME : join(home, CODEX_FOLDER);
    return [join(folder, CODEX_CONFIG)];
  }

  const [usual, ...others] = claudeDesktopFolders({ home, platform, env });
  return [join(usual, CLAUDE_DESKTOP_CONFIG), ...others.map((folder) => join(folder, CLAUDE_DESKTOP_CONFIG))];
}

/** The app's config file in its usual place. */
export function clientConfigPath(client: ConfiguredClientName, place: ClientPlace): string {
  return possibleFiles(client, place)[0];
}

async function exists(path: string): Promise<boolean> {
  return access(path).then(
    () => true,
    () => false,
  );
}

/**
 * The files our entry belongs in: one in each folder the app has made, else the usual one. Claude Desktop on
 * Windows can have several and does not say which it reads; an entry in a file it ignores changes nothing.
 */
export async function clientConfigFiles(client: ConfiguredClientName, place: ClientPlace): Promise<string[]> {
  const files = possibleFiles(client, place);
  const hasFolder = await Promise.all(files.map((file) => exists(dirname(file))));
  const present = files.filter((_, index) => hasFolder[index]);
  return present.length > 0 ? present : [files[0]];
}
