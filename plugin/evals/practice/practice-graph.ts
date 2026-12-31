import { createHash } from 'node:crypto';
import { constants } from 'node:fs';
import { access, cp, mkdir, readdir, rename, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { LogseqRoot } from './logseq-root.ts';
import { PRACTICE_GRAPH, PRACTICE_SCHEMA } from './practice-constants.ts';
import type { GraphSchema } from './practice-constants.ts';
import { practiceImports } from './practice-edn.ts';
import type { PracticePage } from './practice-notes.ts';

/** Kept between runs: building the graph takes about half a minute, copying it a moment. */
const TEMPLATES_FOLDER = fileURLToPath(new URL('../.graphs/', import.meta.url));
/** Where the `logseq` program keeps the graphs of a root folder. */
const GRAPHS = 'graphs';
const IMPORT_FILE = 'import.edn';
const FINGERPRINT_CHARS = 16;

/** What a graph is made from. The name tells apart the graphs of different evals, which are all kept. */
export type GraphPlan = { name: string; pages: readonly PracticePage[]; schema: GraphSchema };

export const practicePlan = (pages: readonly PracticePage[]): GraphPlan => ({
  name: 'practice',
  pages,
  schema: PRACTICE_SCHEMA,
});

const exists = (path: string): Promise<boolean> =>
  access(path).then(
    () => true,
    () => false,
  );

export async function importTemplate(folder: string, imports: readonly string[], create = true): Promise<void> {
  const root = new LogseqRoot(folder);
  await mkdir(folder, { recursive: true });
  if (create) await root.run(['graph', 'create', `--graph=${PRACTICE_GRAPH}`]);

  const file = join(folder, IMPORT_FILE);

  try {
    for (const text of imports) {
      await writeFile(file, text);
      await root.run(['graph', 'import', `--graph=${PRACTICE_GRAPH}`, '--type=edn', `--input=${file}`]);
    }
  } finally {
    await root.stopServer(PRACTICE_GRAPH);
  }
}

/** A name for these exact notes. It changes with every change in them. */
export const practiceFingerprint = (imports: readonly string[]): string =>
  createHash('sha256').update(imports.join('\n')).digest('hex').slice(0, FINGERPRINT_CHARS);

/** Builds the graph when the notes have changed since the last time, and returns its folder. */
export async function practiceTemplate({ name, pages, schema }: GraphPlan): Promise<string> {
  const imports = practiceImports(pages, schema);
  const folderName = `${name}-${practiceFingerprint(imports)}`;
  const folder = join(TEMPLATES_FOLDER, folderName);
  if (await exists(folder)) return folder;

  console.log('Building the practice graph from the notes. This is only needed after a change in them.');
  const unfinished = `${folder}.unfinished`;
  await rm(unfinished, { recursive: true, force: true });
  await importTemplate(unfinished, imports);
  await rename(unfinished, folder);
  const older = (await readdir(TEMPLATES_FOLDER)).filter(
    (entry) => entry.startsWith(`${name}-`) && entry !== folderName,
  );
  await Promise.all(older.map((entry) => rm(join(TEMPLATES_FOLDER, entry), { recursive: true, force: true })));
  return folder;
}

/** A fresh copy of the graph in `folder`, which must not exist yet. */
export async function copyPractice(template: string, folder: string): Promise<LogseqRoot> {
  await mkdir(folder, { recursive: true });
  await cp(join(template, GRAPHS), join(folder, GRAPHS), { recursive: true, mode: constants.COPYFILE_FICLONE });
  return new LogseqRoot(folder);
}
