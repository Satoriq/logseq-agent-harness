import { join } from 'node:path';
import { archiveSafeFileSystem } from '../logseq-runtime.ts';
import { ARCHIVE_TEXT, ARCHIVE_TOOL, WINDOWS_ROOT_FALLBACK } from './pinned-archive-constants.ts';
import { runOrThrow } from './run-tool.ts';
import type { RunTool } from './types.ts';

/** Electron apps hold `.asar` archives: see archiveSafeFileSystem. */
const { access, mkdir, rm } = archiveSafeFileSystem();

export type ExtractRequest = {
  zip: string;
  into: string;
  system: string;
  windowsRoot?: string | undefined;
};

async function hasUnzip(): Promise<boolean> {
  return access(ARCHIVE_TOOL.unzip).then(
    () => true,
    () => false,
  );
}

/**
 * Unpacks with the system's own tool: `ditto` keeps the macOS bundle's links and attributes, Windows' built-in
 * `tar.exe` reads zips, and Linux uses `unzip`, which some desktops lack.
 */
export async function extractZip(request: ExtractRequest, runTool: RunTool): Promise<void> {
  const { zip, into, system, windowsRoot = process.env.SystemRoot ?? WINDOWS_ROOT_FALLBACK } = request;
  await rm(into, { recursive: true, force: true });
  await mkdir(into, { recursive: true });

  if (system === 'darwin') return runOrThrow(runTool, ARCHIVE_TOOL.ditto, ['-x', '-k', zip, into]);

  if (system === 'win32') {
    return runOrThrow(runTool, join(windowsRoot, ARCHIVE_TOOL.windowsTar), ['-xf', zip, '-C', into]);
  }

  if (!(await hasUnzip())) throw new Error(ARCHIVE_TEXT.unzipMissing);

  return runOrThrow(runTool, ARCHIVE_TOOL.unzip, ['-q', zip, '-d', into]);
}
