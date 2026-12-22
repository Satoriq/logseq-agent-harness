import { StreamingSha256 } from '../gpu/artifact-integrity.ts';

const textEncoder = new TextEncoder();

export function sha256Hex(text: string): string {
  return new StreamingSha256().update(textEncoder.encode(text)).digestHex();
}
