import { readFile, writeFile } from 'node:fs/promises';
import { ELECTRON_FUSES, HELPER_TEXT } from './helper-app-constants.ts';

/** Version byte, then length byte, then the wire. */
const HEADER_BYTES = 2;
/** A universal macOS binary holds one wire per architecture. */
const MAX_WIRES = 2;

function wirePositions(binary: Buffer): number[] {
  const sentinel = Buffer.from(ELECTRON_FUSES.sentinel);
  const positions: number[] = [];

  for (let index = binary.indexOf(sentinel); index !== -1; index = binary.indexOf(sentinel, index + 1)) {
    positions.push(index + sentinel.length);
  }

  return positions;
}

/** Where each node fuse sits in one wire. A fuse the binary marks as removed stays removed. */
function nodeFuseOffsets(binary: Buffer, position: number): number[] {
  if (binary[position] !== ELECTRON_FUSES.version) throw new Error(HELPER_TEXT.noFuses);

  const length = binary[position + 1] ?? 0;
  if (ELECTRON_FUSES.nodeFuses.some((fuse) => fuse >= length)) throw new Error(HELPER_TEXT.noFuses);

  return ELECTRON_FUSES.nodeFuses
    .map((fuse) => position + HEADER_BYTES + fuse)
    .filter((offset) => binary[offset] !== ELECTRON_FUSES.removed);
}

/**
 * Turns off RunAsNode and Node's options and inspector switches in Electron's framework binary, so no other
 * program can run our app as plain Node and borrow its microphone permission. Done before signing.
 */
export async function disableNodeFuses(framework: string): Promise<void> {
  const binary = await readFile(framework);
  const positions = wirePositions(binary);
  if (positions.length === 0 || positions.length > MAX_WIRES) throw new Error(HELPER_TEXT.noFuses);

  // Every wire is checked before the first byte changes.
  const offsets = positions.flatMap((position) => nodeFuseOffsets(binary, position));
  for (const offset of offsets) binary.writeUInt8(ELECTRON_FUSES.disabled, offset);

  await writeFile(framework, binary);
}

/** The fuse bytes, for tests and the status check. */
export async function readNodeFuses(framework: string): Promise<number[][]> {
  const binary = await readFile(framework);
  return wirePositions(binary).map((position) =>
    ELECTRON_FUSES.nodeFuses.map((fuse) => binary[position + HEADER_BYTES + fuse] ?? 0),
  );
}
