import { createHash } from 'node:crypto';
import { readdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

/** Everything that decides how the assistant works with notes: the Orchestrator, its prompts, its tools and the search. */
const PROGRAM_FOLDERS = [
  '../../orchestrator/src',
  '../../orchestrator/prompts',
  '../../core/src',
  '../src/engine/native-rag',
  '../src/engine/lexical',
];
/** What each eval asks, and how it decides what is right. */
const CHECK_FOLDERS = {
  work: ['./tasks', './work', './practice'],
  harness: ['./harness', './practice'],
  privacy: ['./privacy', './harness', './practice'],
  tools: ['./tools', './practice'],
  demo: ['./demo', './practice', './questions', './tools'],
} as const;
/** The single checks of the harness evals. The privacy evals use the lab around them, but none of these. */
const HARNESS_CHECKS = /[\\/]harness[\\/]checks[\\/][^\\/]+-checks\.ts$/u;
const VERSION_CHARS = 12;
const HIDDEN = '.';

/** Files that the system puts into every folder, such as .DS_Store, are left out. */
async function filesIn(folder: string): Promise<string[]> {
  const entries = await readdir(folder, { recursive: true, withFileTypes: true });
  return entries
    .filter((entry) => entry.isFile() && !entry.name.startsWith(HIDDEN))
    .map(({ parentPath, name }) => join(parentPath, name))
    .sort();
}

async function versionOf(folders: readonly string[], leftOut?: RegExp): Promise<string> {
  const hash = createHash('sha256');
  const files = await Promise.all(folders.map((folder) => filesIn(fileURLToPath(new URL(folder, import.meta.url)))));
  const wanted = files.flat().filter((file) => leftOut?.test(file) !== true);
  for (const file of wanted) hash.update(await readFile(file));

  return hash.digest('hex').slice(0, VERSION_CHARS);
}

/** Stands for the exact code that a run used, also between two versions. Two runs with the same one are reruns. */
export const programVersion = (): Promise<string> => versionOf(PROGRAM_FOLDERS);

/** Another one means: the eval was changed, so a new result need not come from the program. */
export const checksVersion = (name: keyof typeof CHECK_FOLDERS): Promise<string> =>
  versionOf(CHECK_FOLDERS[name], name === 'privacy' ? HARNESS_CHECKS : undefined);
