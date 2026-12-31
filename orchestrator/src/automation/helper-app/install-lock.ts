import { readFile, rm, writeFile } from 'node:fs/promises';
import { HELPER_FILE_MODE, HELPER_TEXT } from './helper-app-constants.ts';

/** Whether a process still runs; signal 0 only checks. */
export function isProcessAlive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    // EPERM: it runs, under another user.
    return (error as NodeJS.ErrnoException).code === 'EPERM';
  }
}

export type LockOptions = { pid: number; isAlive: (pid: number) => boolean };

async function holder(file: string): Promise<number | null> {
  const pid = Number.parseInt(await readFile(file, 'utf8').catch(() => ''), 10);
  return Number.isInteger(pid) && pid > 0 ? pid : null;
}

async function tryCreate(file: string, pid: number): Promise<boolean> {
  try {
    await writeFile(file, String(pid), { flag: 'wx', mode: HELPER_FILE_MODE.private });
    return true;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'EEXIST') return false;

    throw error;
  }
}

/**
 * One install at a time across processes: the Orchestrator and a `helper install` in a terminal. A lock left by a
 * process that is gone is taken over. Resolves to the function that releases it.
 */
export async function acquireInstallLock(file: string, options: LockOptions): Promise<() => Promise<void>> {
  const release = () => rm(file, { force: true });
  if (await tryCreate(file, options.pid)) return release;

  const pid = await holder(file);
  if (pid !== null && pid !== options.pid && options.isAlive(pid)) throw new Error(HELPER_TEXT.busy(pid));

  await rm(file, { force: true });
  if (!(await tryCreate(file, options.pid))) throw new Error(HELPER_TEXT.busy(pid ?? 0));

  return release;
}
