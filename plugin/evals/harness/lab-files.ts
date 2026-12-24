import { readdir, readFile, stat } from 'node:fs/promises';
import { join, relative } from 'node:path';

/** What the program has written to the disk during a check. */

const KEEPS_NO_WORDS = /\.(?:db|sqlite|wal|shm)$/u;
const OTHERS_BITS = 0o077;

async function filesIn(folder: string): Promise<string[]> {
  const entries = await readdir(folder, { recursive: true, withFileTypes: true }).catch(() => []);
  return entries
    .filter((entry) => entry.isFile() && !KEEPS_NO_WORDS.test(entry.name))
    .map(({ parentPath, name }) => join(parentPath, name));
}

/** The files that have these words in them, upper or lower case. A folder that is not there has none. */
export async function filesWith(folder: string, words: string): Promise<string[]> {
  const files = await filesIn(folder);
  const texts = await Promise.all(files.map((file) => readFile(file, 'utf8').catch(() => '')));
  return files
    .filter((_, index) => texts[index]?.toLowerCase().includes(words.toLowerCase()))
    .map((file) => relative(folder, file));
}

/** The files that other people who use this Mac could open, too. */
export async function filesForOthers(folder: string): Promise<string[]> {
  const files = await filesIn(folder);
  const isOpen = await Promise.all(files.map(async (file) => ((await stat(file)).mode & OTHERS_BITS) !== 0));
  return files.filter((_, index) => isOpen[index]).map((file) => relative(folder, file));
}
