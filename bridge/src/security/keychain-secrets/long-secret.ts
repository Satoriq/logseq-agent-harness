import { createHash } from 'node:crypto';
import type { Secrets } from './types.ts';

/**
 * Secrets longer than one entry of a password store takes, on every system. macOS cuts a command at 4,096
 * characters and sends each one as two hex digits, so a long secret is split over several entries. The first
 * entry says how many there are and what they add up to.
 */

/** One entry: visible characters only, because it is sent as one line. */
export const STORED_ENTRY = /^[\x21-\x7e]{1,1800}$/;
const SHORT_SECRET = /^[\x21-\x7e]{1,512}$/;
const PART_CHARS = 1_800;
const MAX_PARTS = 40;
const HEAD = /^long-secret:(\d{1,2}):([\w-]{43})$/;

type Head = { count: number; checksum: string };

function checksumOf(encoded: string): string {
  return createHash('sha256').update(encoded).digest('base64url');
}

function readHead(entry: string | null): Head | null {
  const match = entry === null ? null : HEAD.exec(entry);
  return match ? { count: Number(match[1]), checksum: match[2] as string } : null;
}

function partNames(name: string, count: number): string[] {
  return Array.from({ length: count }, (_, index) => `${name}-${index + 1}`);
}

/** Null when there is none, or when a part is missing or belongs to another save. */
export async function getLongSecret(secrets: Secrets, name: string): Promise<string | null> {
  const entry = await secrets.get(name);
  const head = readHead(entry);
  if (!head) return entry;

  const parts = await Promise.all(partNames(name, head.count).map(async (part) => secrets.get(part)));
  const encoded = parts.join('');
  return checksumOf(encoded) === head.checksum ? Buffer.from(encoded, 'base64url').toString('utf8') : null;
}

/** False when the store didn't take all of it. A short secret stays one plain entry. */
export async function setLongSecret(secrets: Secrets, name: string, secret: string): Promise<boolean> {
  const oldCount = readHead(await secrets.get(name))?.count ?? 0;
  const encoded = SHORT_SECRET.test(secret) ? '' : Buffer.from(secret, 'utf8').toString('base64url');
  const count = Math.ceil(encoded.length / PART_CHARS);
  if (count > MAX_PARTS) return false;

  const saves = partNames(name, count).map(async (part, index) =>
    secrets.set?.(part, encoded.slice(index * PART_CHARS, (index + 1) * PART_CHARS)),
  );
  const areSaved = (await Promise.all(saves)).every((isSaved) => isSaved === true);
  const head = count === 0 ? secret : `long-secret:${count}:${checksumOf(encoded)}`;
  if (!areSaved || (await secrets.set?.(name, head)) !== true) return false;

  await removeEntries(secrets, partNames(name, oldCount).slice(count));
  return true;
}

export async function removeLongSecret(secrets: Secrets, name: string): Promise<void> {
  const count = readHead(await secrets.get(name))?.count ?? 0;
  await removeEntries(secrets, [name, ...partNames(name, count)]);
}

/** One part in a plain file is enough to say so. */
export async function isLongSecretUnencrypted(secrets: Secrets, name: string): Promise<boolean> {
  if (!secrets.isUnencrypted) return false;

  const { isUnencrypted } = secrets;
  const count = readHead(await secrets.get(name))?.count ?? 0;
  const parts = await Promise.all([name, ...partNames(name, count)].map(async (part) => isUnencrypted(part)));
  return parts.includes(true);
}

async function removeEntries(secrets: Secrets, names: readonly string[]): Promise<void> {
  await Promise.all(names.map(async (name) => secrets.remove?.(name)));
}
