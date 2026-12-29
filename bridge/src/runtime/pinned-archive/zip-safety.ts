import { posix } from 'node:path';
import { ARCHIVE_TEXT } from './pinned-archive-constants.ts';
import type { ZipEntry } from './zip-entries.ts';

/**
 * A downloaded zip may unpack only inside its own folder. Its checksum is pinned, so this guards against a
 * mistake in the pin or a bug in a system extractor rather than against a changed download.
 */

const DRIVE_LETTER = /^[a-z]:/iu;
const PARENT = '..';
const TRAILING_SLASHES = /\/+$/u;

function hasUnsafeShape(name: string): boolean {
  return (
    name === '' ||
    name.startsWith('/') ||
    name.includes('\\') ||
    name.includes('\0') ||
    DRIVE_LETTER.test(name) ||
    name.split('/').includes(PARENT)
  );
}

/** A link resolves from its own folder and must stay inside the zip's folder. */
function linkEscapes(entry: ZipEntry): boolean {
  const target = entry.linkTarget ?? '';
  if (target === '' || target.startsWith('/') || target.includes('\\') || DRIVE_LETTER.test(target)) return true;

  const resolved = posix.normalize(posix.join(posix.dirname(entry.name), target));
  return resolved === PARENT || resolved.startsWith(`${PARENT}/`);
}

/**
 * Whether the entry lies under a folder that is itself a link. Link checks are by name, so a chain of links
 * could walk out where the names look harmless; Electron's zips store nothing under a linked folder.
 */
function isUnderLink(name: string, links: ReadonlySet<string>): boolean {
  const parts = name.split('/');
  return parts.slice(1).some((_, index) => links.has(parts.slice(0, index + 1).join('/')));
}

function entryProblem(entry: ZipEntry, links: ReadonlySet<string>): string | null {
  if (hasUnsafeShape(entry.name)) return 'an unsafe path';
  if (isUnderLink(entry.name, links)) return 'an entry inside a linked folder';

  return entry.isSymlink && linkEscapes(entry) ? 'a link that points outside it' : null;
}

/** Throws on the first entry that could write outside the folder, and on an archive that unpacks to more than `maxUnpackedBytes`. */
export function checkZipEntries(entries: readonly ZipEntry[], maxUnpackedBytes: number): void {
  const links = new Set(
    entries.filter((entry) => entry.isSymlink).map((entry) => entry.name.replace(TRAILING_SLASHES, '')),
  );
  let unpackedBytes = 0;

  for (const entry of entries) {
    const problem = entryProblem(entry, links);
    if (problem) throw new Error(`The zip holds ${problem}: ${JSON.stringify(entry.name)}.`);

    unpackedBytes += entry.unpackedBytes;
  }

  if (unpackedBytes > maxUnpackedBytes) throw new Error(ARCHIVE_TEXT.tooLarge);
}
