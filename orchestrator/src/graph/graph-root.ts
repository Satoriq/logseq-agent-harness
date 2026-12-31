import { realpath, stat } from 'node:fs/promises';
import { homedir } from 'node:os';
import { basename, dirname, isAbsolute, join, resolve } from 'node:path';

const MAX_GRAPH_PATH_CHARS = 4_096;
const GRAPHS_FOLDER = 'graphs';
const DATABASE_FILE = 'db.sqlite';

/** Where the `logseq` command looks when it gets no `--root-dir`. */
export const defaultGraphRoot = (): string => join(homedir(), 'logseq');

export function isPossibleGraphPath(graphPath: string): boolean {
  return (
    graphPath.length > 0 &&
    graphPath.length <= MAX_GRAPH_PATH_CHARS &&
    !graphPath.includes('\0') &&
    isAbsolute(graphPath)
  );
}

async function isSameFolder(first: string, second: string): Promise<boolean> {
  if (first === second) return true;

  const [firstReal, secondReal] = await Promise.all([first, second].map((path) => realpath(path).catch(() => path)));
  return firstReal === secondReal;
}

/**
 * The data folder of the Logseq app that has this graph open, from the graph's own folder `<root>/graphs/<graph>`.
 * Null is the default folder. A second Logseq with its own data folder can have a graph of the same name, so a
 * name alone would open the wrong one. A folder with another layout is not a database that the command can open there.
 */
export async function graphRootFrom(graphPath: string, defaultRoot = defaultGraphRoot()): Promise<string | null> {
  if (!isPossibleGraphPath(graphPath)) throw new Error('invalid graph path');

  const folder = resolve(graphPath);
  const graphsFolder = dirname(folder);
  const isDatabase = await stat(join(folder, DATABASE_FILE)).then(
    (file) => file.isFile(),
    () => false,
  );
  if (basename(graphsFolder) !== GRAPHS_FOLDER || !isDatabase) return null;

  const root = dirname(graphsFolder);
  return (await isSameFolder(root, defaultRoot)) ? null : root;
}
