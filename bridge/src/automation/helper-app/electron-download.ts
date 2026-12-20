import { createHash } from 'node:crypto';
import { open, rm } from 'node:fs/promises';
import type { FileHandle } from 'node:fs/promises';
import { HELPER_FILE_MODE, HELPER_TEXT } from './helper-app-constants.ts';
import type { ElectronAsset } from './types.ts';

export type DownloadRequest = {
  url: string;
  asset: ElectronAsset;
  /** The file the zip is streamed into. It is deleted unless the download matches the pin. */
  file: string;
  fetch: typeof fetch;
  timeoutMs: number;
  onBytes: (bytes: number) => void;
};

async function streamInto(handle: FileHandle, body: ReadableStream<Uint8Array>, request: DownloadRequest) {
  const hash = createHash('sha256');
  let bytes = 0;

  for await (const chunk of body) {
    bytes += chunk.byteLength;
    // Stop at once on a larger download instead of filling the disk.
    if (bytes > request.asset.size) throw new Error(HELPER_TEXT.sizeMismatch(bytes, request.asset.size));

    hash.update(chunk);
    await handle.write(chunk);
    request.onBytes(bytes);
  }

  return { bytes, sha256: hash.digest('hex') };
}

/**
 * Downloads one pinned Electron zip with Node's fetch, hashing while it streams. The file is kept only when
 * both its size and its SHA-256 match the pin; otherwise it is deleted and the install stops.
 */
export async function downloadElectron(request: DownloadRequest): Promise<void> {
  const handle = await open(request.file, 'w', HELPER_FILE_MODE.private);

  try {
    const response = await request.fetch(request.url, { signal: AbortSignal.timeout(request.timeoutMs) });
    if (!response.ok || !response.body) throw new Error(HELPER_TEXT.httpError(response.status));

    const { bytes, sha256 } = await streamInto(handle, response.body, request);
    if (bytes !== request.asset.size) throw new Error(HELPER_TEXT.sizeMismatch(bytes, request.asset.size));
    if (sha256 !== request.asset.sha256) throw new Error(HELPER_TEXT.checksumMismatch);
  } catch (error) {
    await handle.close();
    await rm(request.file, { force: true });
    throw error;
  }

  await handle.close();
}
