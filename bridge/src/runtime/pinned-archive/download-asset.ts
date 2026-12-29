import { createHash } from 'node:crypto';
import { open, rm } from 'node:fs/promises';
import type { FileHandle } from 'node:fs/promises';
import { ARCHIVE_TEXT, DOWNLOAD_FILE_MODE } from './pinned-archive-constants.ts';
import type { PinnedAsset } from './types.ts';

export type DownloadRequest = {
  /** What is downloaded, for the messages: "Electron". */
  product: string;
  url: string;
  asset: PinnedAsset;
  /** The file the zip is streamed into. It is deleted unless the download matches the pin. */
  file: string;
  fetch: typeof fetch;
  timeoutMs: number;
  onBytes?: (bytes: number) => void;
};

async function streamInto(handle: FileHandle, body: ReadableStream<Uint8Array>, request: DownloadRequest) {
  const { asset, product, onBytes } = request;
  const hash = createHash('sha256');
  let bytes = 0;

  for await (const chunk of body) {
    bytes += chunk.byteLength;
    // Stop at once on a larger download instead of filling the disk.
    if (bytes > asset.size) throw new Error(ARCHIVE_TEXT.sizeMismatch(product, bytes, asset.size));

    hash.update(chunk);
    await handle.write(chunk);
    onBytes?.(bytes);
  }

  return { bytes, sha256: hash.digest('hex') };
}

/**
 * Downloads one pinned zip with Node's fetch, hashing while it streams. The file is kept only when both its size
 * and its SHA-256 match the pin; otherwise it is deleted and the install stops.
 */
export async function downloadAsset(request: DownloadRequest): Promise<void> {
  const { product, asset, file } = request;
  const handle = await open(file, 'w', DOWNLOAD_FILE_MODE);

  try {
    const response = await request.fetch(request.url, { signal: AbortSignal.timeout(request.timeoutMs) });
    if (!response.ok || !response.body) throw new Error(ARCHIVE_TEXT.httpError(product, response.status));

    const { bytes, sha256 } = await streamInto(handle, response.body, request);
    if (bytes !== asset.size) throw new Error(ARCHIVE_TEXT.sizeMismatch(product, bytes, asset.size));
    if (sha256 !== asset.sha256) throw new Error(ARCHIVE_TEXT.checksumMismatch);
  } catch (error) {
    await handle.close();
    await rm(file, { force: true });
    throw error;
  }

  await handle.close();
}
