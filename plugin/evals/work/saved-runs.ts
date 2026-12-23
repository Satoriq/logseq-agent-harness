import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { WORK_ERROR } from './work-constants.ts';
import type { WorkRun } from './work-run.ts';

/** Keeps the attempts of a run in a file that git ignores: they hold whole answers. */

export const RUNS_FOLDER = new URL('../.runs/', import.meta.url);

export type SavedRuns = {
  /** With which versions the attempts were made. */
  about: Record<string, string>;
  runs: WorkRun[];
};

const fileOf = (name: string): URL => new URL(`${name}.json`, RUNS_FOLDER);

export async function readRuns(name: string): Promise<SavedRuns> {
  const text = await readFile(fileOf(name), 'utf8').catch(() => null);
  if (text === null) throw new Error(WORK_ERROR.noSavedRuns);

  return JSON.parse(text) as SavedRuns;
}

export async function writeRuns(name: string, saved: SavedRuns): Promise<void> {
  await mkdir(RUNS_FOLDER, { recursive: true });
  await writeFile(fileOf(name), JSON.stringify(saved));
}

/** The attempts to grade again. The checks may have changed since then, the notes not. */
export async function runsToGrade(name: string, notes: string): Promise<SavedRuns> {
  const saved = await readRuns(name);
  if (saved.about.notes !== notes) throw new Error(WORK_ERROR.otherVersion);

  return saved;
}

/** The attempts that a run can go on from: of the same program, on the same notes, and not broken off. */
export async function runsToContinue(name: string, about: Record<string, string>): Promise<WorkRun[]> {
  const saved = await readRuns(name).catch(() => null);
  if (!saved) return [];

  const isSame = saved.about.notes === about.notes && saved.about.program === about.program;
  if (!isSame) throw new Error(WORK_ERROR.otherVersion);

  return saved.runs.filter(({ error }) => error === null);
}
