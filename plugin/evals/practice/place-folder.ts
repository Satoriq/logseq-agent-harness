import { existsSync } from 'node:fs';
import { mkdtemp, rename, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { PRACTICE_ERROR } from './practice-constants.ts';

const PLACE_NAME = 'logseq-ai-practice';
/** Stands in the folder of every place that a run has opened. */
const OWNER_FILE = 'opened-by';

/** The folder of a place. It is there only while the place is open. */
export const placeFolder = (slot: number): string => join(tmpdir(), `${PLACE_NAME}-${slot}`);

/**
 * Makes the folder of a place, unless another run has it. A folder without an owner belongs to nobody: a `logseq`
 * command that was still at work when its place was closed makes one again.
 */
export async function takeFolder(folder: string): Promise<void> {
  if (!existsSync(join(folder, OWNER_FILE))) await rm(folder, { recursive: true, force: true });

  const fresh = await mkdtemp(`${folder}-new-`);
  await writeFile(join(fresh, OWNER_FILE), String(process.pid));

  try {
    // Fails when a folder with anything in it is there, so the name and the owner appear at the same moment.
    await rename(fresh, folder);
  } catch {
    await rm(fresh, { recursive: true, force: true });
    throw new Error(PRACTICE_ERROR.taken(folder));
  }
}
