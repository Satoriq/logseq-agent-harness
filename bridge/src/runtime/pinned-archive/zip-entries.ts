import { open } from 'node:fs/promises';
import type { FileHandle } from 'node:fs/promises';
import { inflateRawSync } from 'node:zlib';

/**
 * Reads a zip's table of contents (its central directory) without extracting anything, so every path and
 * link can be checked before a system tool unpacks it. Handles zip64, which large archives use.
 */

export type ZipEntry = {
  name: string;
  unpackedBytes: number;
  isSymlink: boolean;
  /** Where a symlink points, as stored in the zip. */
  linkTarget?: string;
};

const SIGNATURE = {
  endOfDirectory: 0x06_05_4b_50,
  zip64End: 0x06_06_4b_50,
  zip64Locator: 0x07_06_4b_50,
  directoryEntry: 0x02_01_4b_50,
  localHeader: 0x04_03_4b_50,
} as const;
/** The end record is 22 bytes plus a comment of up to 65 535 bytes. */
const END_RECORD = { size: 22, maxComment: 0xff_ff, entries: 10, directorySize: 12, directoryOffset: 16 } as const;
const ZIP64_LOCATOR = { size: 20, endOffset: 8 } as const;
const ZIP64_END = { size: 56, entries: 32, directorySize: 40, directoryOffset: 48 } as const;
const ENTRY = {
  size: 46,
  madeBy: 4,
  method: 10,
  packedSize: 20,
  unpackedSize: 24,
  nameLength: 28,
  extraLength: 30,
  commentLength: 32,
  externalAttributes: 38,
  localOffset: 42,
} as const;
const LOCAL_HEADER = { size: 30, nameLength: 26, extraLength: 28 } as const;
const UNIX_SYSTEM = 3;
/** The Unix file mode sits in the high 16 bits of the external attributes. */
const UNIX_MODE_SHIFT = 16;
const FILE_TYPE_MASK = 0o170_000;
const SYMLINK_TYPE = 0o120_000;
const DEFLATED = 8;
const STORED = 0;
const SHORT_MAX = 0xff_ff;
const LONG_MAX = 0xff_ff_ff_ff;
/** A link target is a short path; a larger one is not a real symlink. */
const MAX_LINK_BYTES = 4_096;

type Directory = { entries: number; size: number; offset: number };

async function readAt(handle: FileHandle, position: number, length: number): Promise<Buffer> {
  const buffer = Buffer.alloc(length);
  const { bytesRead } = await handle.read(buffer, 0, length, position);
  if (bytesRead !== length) throw new Error('The zip ends early.');

  return buffer;
}

async function findEndRecord(handle: FileHandle): Promise<{ record: Buffer; position: number }> {
  const { size } = await handle.stat();
  const tailLength = Math.min(size, END_RECORD.size + END_RECORD.maxComment);
  const tail = await readAt(handle, size - tailLength, tailLength);

  for (let index = tail.length - END_RECORD.size; index >= 0; index -= 1) {
    if (tail.readUInt32LE(index) === SIGNATURE.endOfDirectory) {
      return { record: tail.subarray(index, index + END_RECORD.size), position: size - tailLength + index };
    }
  }

  throw new Error('This is not a zip file.');
}

async function zip64Directory(handle: FileHandle, endPosition: number): Promise<Directory> {
  const locator = await readAt(handle, endPosition - ZIP64_LOCATOR.size, ZIP64_LOCATOR.size);
  if (locator.readUInt32LE(0) !== SIGNATURE.zip64Locator) throw new Error('The zip64 locator is missing.');

  const end = await readAt(handle, Number(locator.readBigUInt64LE(ZIP64_LOCATOR.endOffset)), ZIP64_END.size);
  if (end.readUInt32LE(0) !== SIGNATURE.zip64End) throw new Error('The zip64 end record is missing.');

  return {
    entries: Number(end.readBigUInt64LE(ZIP64_END.entries)),
    size: Number(end.readBigUInt64LE(ZIP64_END.directorySize)),
    offset: Number(end.readBigUInt64LE(ZIP64_END.directoryOffset)),
  };
}

async function readDirectoryLocation(handle: FileHandle): Promise<Directory> {
  const { record, position } = await findEndRecord(handle);
  const directory = {
    entries: record.readUInt16LE(END_RECORD.entries),
    size: record.readUInt32LE(END_RECORD.directorySize),
    offset: record.readUInt32LE(END_RECORD.directoryOffset),
  };
  const isZip64 = directory.entries === SHORT_MAX || directory.size === LONG_MAX || directory.offset === LONG_MAX;
  return isZip64 ? zip64Directory(handle, position) : directory;
}

type RawEntry = ZipEntry & { method: number; packedBytes: number; localOffset: number };

function parseEntry(directory: Buffer, position: number): { entry: RawEntry; nextPosition: number } {
  if (directory.readUInt32LE(position) !== SIGNATURE.directoryEntry) throw new Error('The zip directory is damaged.');

  const nameLength = directory.readUInt16LE(position + ENTRY.nameLength);
  const nextPosition =
    position +
    ENTRY.size +
    nameLength +
    directory.readUInt16LE(position + ENTRY.extraLength) +
    directory.readUInt16LE(position + ENTRY.commentLength);
  const isUnix = directory.readUInt8(position + ENTRY.madeBy + 1) === UNIX_SYSTEM;
  const mode = directory.readUInt32LE(position + ENTRY.externalAttributes) >>> UNIX_MODE_SHIFT;
  const entry: RawEntry = {
    name: directory.toString('utf8', position + ENTRY.size, position + ENTRY.size + nameLength),
    unpackedBytes: directory.readUInt32LE(position + ENTRY.unpackedSize),
    isSymlink: isUnix && (mode & FILE_TYPE_MASK) === SYMLINK_TYPE,
    method: directory.readUInt16LE(position + ENTRY.method),
    packedBytes: directory.readUInt32LE(position + ENTRY.packedSize),
    localOffset: directory.readUInt32LE(position + ENTRY.localOffset),
  };
  return { entry, nextPosition };
}

/** A symlink's target is its file content. */
async function readLinkTarget(handle: FileHandle, entry: RawEntry): Promise<string> {
  if (entry.packedBytes > MAX_LINK_BYTES) throw new Error(`The link ${entry.name} is too long.`);

  const header = await readAt(handle, entry.localOffset, LOCAL_HEADER.size);
  if (header.readUInt32LE(0) !== SIGNATURE.localHeader) throw new Error('The zip is damaged.');

  const dataStart =
    entry.localOffset +
    LOCAL_HEADER.size +
    header.readUInt16LE(LOCAL_HEADER.nameLength) +
    header.readUInt16LE(LOCAL_HEADER.extraLength);
  const packed = await readAt(handle, dataStart, entry.packedBytes);
  if (entry.method === STORED) return packed.toString('utf8');
  if (entry.method === DEFLATED) return inflateRawSync(packed, { maxOutputLength: MAX_LINK_BYTES }).toString('utf8');

  throw new Error(`The link ${entry.name} uses an unknown compression.`);
}

async function publicEntry(handle: FileHandle, entry: RawEntry): Promise<ZipEntry> {
  const { name, unpackedBytes, isSymlink } = entry;
  if (!isSymlink) return { name, unpackedBytes, isSymlink };

  return { name, unpackedBytes, isSymlink, linkTarget: await readLinkTarget(handle, entry) };
}

/** Every entry of the zip, with link targets. Stops at `maxEntries`, so a crafted zip cannot run long. */
export async function listZipEntries(file: string, maxEntries: number): Promise<ZipEntry[]> {
  const handle = await open(file, 'r');

  try {
    const location = await readDirectoryLocation(handle);
    if (location.entries > maxEntries) throw new Error(`The zip has ${location.entries} entries, too many.`);

    const directory = await readAt(handle, location.offset, location.size);
    const entries: ZipEntry[] = [];
    let position = 0;

    for (let index = 0; index < location.entries; index += 1) {
      const { entry, nextPosition } = parseEntry(directory, position);
      entries.push(await publicEntry(handle, entry));
      position = nextPosition;
    }

    return entries;
  } finally {
    await handle.close();
  }
}
