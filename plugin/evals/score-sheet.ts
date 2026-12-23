import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { basename } from 'node:path';

/**
 * What a run is worth in numbers, small enough to keep with the code. Every eval that wants to be compared writes
 * one, so that `npm run evals:compare` works for all of them.
 */

const SHEETS_FOLDER = new URL('./.runs/sheets/', import.meta.url);
const BASELINES_FOLDER = new URL('./baselines/', import.meta.url);
const SHEET_FILE = '.json';
const SHARE_DECIMALS = 3;

/** One task, question or check. */
export type SheetItem = {
  group: string;
  /** One for each attempt: 1 when it was right, 0 when not. */
  passes: number[];
  /** One for each attempt: which part of it was right, from 0 to 1. */
  shares: number[];
  /** What one attempt took or had on average, such as seconds, tokens or links that lead nowhere. */
  costs: Record<string, number>;
};

export type ScoreSheet = {
  /** What was measured, and with which versions. */
  about: Record<string, string>;
  /** No model took part: the same code always gets the same result, so no difference is luck. */
  isExact?: boolean;
  items: Record<string, SheetItem>;
};

export const mean = (values: readonly number[]): number =>
  values.length === 0 ? 0 : values.reduce((total, value) => total + value, 0) / values.length;

/** Short numbers, so that a saved sheet changes only where something changed. */
export const roundShare = (share: number): number => Number(share.toFixed(SHARE_DECIMALS));

export async function writeSheet(name: string, sheet: ScoreSheet, isBaseline = false): Promise<void> {
  const folder = isBaseline ? BASELINES_FOLDER : SHEETS_FOLDER;
  await mkdir(folder, { recursive: true });
  await writeFile(new URL(`${name}${SHEET_FILE}`, folder), `${JSON.stringify(sheet, null, 1)}\n`);
}

/** Finds a sheet by its name: one of your runs, or a baseline that is kept with the code. */
export async function readSheet(name: string): Promise<ScoreSheet | null> {
  const file = `${basename(name, SHEET_FILE)}${SHEET_FILE}`;

  for (const folder of [SHEETS_FOLDER, BASELINES_FOLDER]) {
    const text = await readFile(new URL(file, folder), 'utf8').catch(() => null);
    if (text !== null) return JSON.parse(text) as ScoreSheet;
  }

  return null;
}
