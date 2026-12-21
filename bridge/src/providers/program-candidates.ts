import { readdir } from 'node:fs/promises';
import { isAbsolute, join } from 'node:path';

export type ProgramName = 'claude' | 'codex';
/** `key` stays the same across updates, so a saved choice survives a new version. */
export type Candidate = { path: string; label: string; key?: string; version?: string };
export type SearchPlace = {
  home: string;
  platform: NodeJS.Platform;
  arch: string;
  env: NodeJS.ProcessEnv;
  systemBinDirectories?: readonly string[];
};

/** Names in a folder, or none when it does not exist. */
export async function entries(directory: string): Promise<string[]> {
  return readdir(directory).catch(() => []);
}

/** The folder an environment variable names, or its usual place in the home folder. */
export function folderFrom(value: string | undefined, home: string, fallback: string): string {
  return value !== undefined && isAbsolute(value) ? value : join(home, fallback);
}
