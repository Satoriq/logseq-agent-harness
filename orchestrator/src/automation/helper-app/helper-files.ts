import { access, readFile, writeFile } from 'node:fs/promises';
import { isHelperLocation, parseHelperSettings } from '../../../../core/src/contracts/helper-app.ts';
import type { HelperLocation, HelperSettings } from '../../../../core/src/contracts/helper-app.ts';
import { replaceFile } from '../../runtime/replace-file.ts';
import { newToken } from '../../security/token-authentication/index.ts';
import { HELPER_FILE_MODE } from './helper-app-constants.ts';
import type { HelperInstallRecord } from './types.ts';

/**
 * The files the Orchestrator keeps for the helper in its data folder. The location and the token decide what runs
 * and what it may do, so they are owner-only and written in one step.
 */

async function exists(path: string): Promise<boolean> {
  try {
    await access(path);
    return true;
  } catch {
    return false;
  }
}

async function readJson(file: string): Promise<unknown> {
  try {
    return JSON.parse(await readFile(file, 'utf8')) as unknown;
  } catch {
    return null;
  }
}

export async function writeJson(file: string, value: unknown, mode: number = HELPER_FILE_MODE.public): Promise<void> {
  await writeFile(file, `${JSON.stringify(value, null, 2)}\n`, { mode });
}

/** Written next to the target, then renamed over it, so a reader never sees half a file. */
async function writePrivateAtomically(file: string, value: unknown): Promise<void> {
  const temporary = `${file}.tmp`;
  await writeJson(temporary, value, HELPER_FILE_MODE.private);
  await replaceFile(temporary, file);
}

function isInstallRecord(value: unknown): value is HelperInstallRecord {
  const record = value as Partial<HelperInstallRecord> | null;
  return (
    typeof record?.version === 'string' && typeof record.path === 'string' && typeof record.installedAt === 'string'
  );
}

/** The install, when its record exists and the app or folder it names is still there. */
export async function readRecord(file: string): Promise<HelperInstallRecord | null> {
  const record = await readJson(file);
  return isInstallRecord(record) && (await exists(record.path)) ? record : null;
}

export function writeRecord(file: string, record: HelperInstallRecord): Promise<void> {
  return writePrivateAtomically(file, record);
}

export async function readLocation(file: string): Promise<HelperLocation | null> {
  const location = await readJson(file);
  return isHelperLocation(location) ? location : null;
}

export function writeLocation(file: string, location: HelperLocation): Promise<void> {
  return writePrivateAtomically(file, location);
}

const TOKEN_MIN_CHARS = 32;

export async function readToken(file: string): Promise<string | null> {
  const saved = (await readJson(file)) as { token?: unknown } | null;
  const token = saved?.token;
  return typeof token === 'string' && token.length >= TOKEN_MIN_CHARS ? token : null;
}

/** A new helper token replaces the old one, which stops working at once. */
export async function writeNewToken(file: string): Promise<string> {
  const token = newToken();
  await writePrivateAtomically(file, { token });
  return token;
}

export async function readSettings(file: string): Promise<HelperSettings> {
  return parseHelperSettings(await readJson(file));
}

export async function writeSettings(file: string, settings: HelperSettings): Promise<void> {
  await writePrivateAtomically(file, settings);
}
