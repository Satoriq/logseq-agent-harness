import { archiveSafeFileSystem } from '../../runtime/logseq-runtime.ts';
import { replaceFile } from '../../runtime/replace-file.ts';
import { dirname, join } from 'node:path';
import { disableNodeFuses } from './electron-fuses.ts';
import {
  ELECTRON_LAYOUT,
  HELPER_APP_NAME,
  HELPER_FILE,
  LOADER_PACKAGE,
  HELPER_TEXT,
  MACOS_PLIST_BOOLEANS,
  MACOS_PLIST_STRINGS,
  SYSTEM_TOOL,
} from './helper-app-constants.ts';
import { executableIn, resourcesIn } from './helper-paths.ts';
import type { HelperSystem } from './helper-paths.ts';
import { writeJson } from './helper-files.ts';
import { runOrThrow } from '../../runtime/pinned-archive/run-tool.ts';
import type { RunTool } from '../../runtime/pinned-archive/types.ts';

/** Electron apps hold `.asar` archives: see archiveSafeFileSystem. */
const { access, copyFile, mkdir, rename, rm } = archiveSafeFileSystem();

async function exists(path: string): Promise<boolean> {
  try {
    await access(path);
    return true;
  } catch {
    return false;
  }
}

/** The extracted folder holds Electron's program where this system's release keeps it. */
export async function checkLayout(root: string, system: HelperSystem): Promise<void> {
  const executable = executableIn(root, system);
  if (!(await exists(executable))) throw new Error(HELPER_TEXT.badLayout(executable));
}

export type LoaderFiles = { loaderScript: string; locationFile: string; version: string };

/**
 * Writes our loader into Electron's `resources/app/`, which Electron runs before its own default app, and
 * removes that default app so a broken loader never falls back to it.
 */
export async function writeLoader(root: string, system: HelperSystem, files: LoaderFiles): Promise<void> {
  if (!(await exists(files.loaderScript))) throw new Error(HELPER_TEXT.missingLoader);

  const resources = resourcesIn(root, system);
  const app = join(resources, LOADER_PACKAGE.appFolder);
  await mkdir(app, { recursive: true });
  await copyFile(files.loaderScript, join(app, HELPER_FILE.loader));
  await writeJson(join(app, HELPER_FILE.packageJson), {
    name: LOADER_PACKAGE.name,
    productName: HELPER_APP_NAME,
    version: files.version,
    type: LOADER_PACKAGE.moduleType,
    main: HELPER_FILE.loader,
  });
  await writeJson(join(app, HELPER_FILE.loaderConfig), { locationFile: files.locationFile });
  await rm(join(resources, HELPER_FILE.defaultApp), { force: true });
}

/** Names the app "Logseq AI" with its own bundle id and microphone text, and hides it from the Dock. */
async function brandMacApp(app: string, runTool: RunTool): Promise<void> {
  const plist = join(app, ...ELECTRON_LAYOUT.darwin.infoPlist);

  for (const [key, value] of MACOS_PLIST_STRINGS) {
    await runOrThrow(runTool, SYSTEM_TOOL.plutil, ['-replace', key, '-string', value, plist]);
  }

  for (const [key, value] of MACOS_PLIST_BOOLEANS) {
    await runOrThrow(runTool, SYSTEM_TOOL.plutil, ['-replace', key, '-bool', value ? 'YES' : 'NO', plist]);
  }
}

/**
 * Turns the official Electron.app into "Logseq AI": its name, the node fuses off, then an ad-hoc signature
 * over the changed bundle, checked strictly. Never the hardened runtime: without a Developer ID it would
 * block the microphone.
 */
export async function assembleMacApp(app: string, runTool: RunTool): Promise<void> {
  await brandMacApp(app, runTool);
  await disableNodeFuses(join(app, ...ELECTRON_LAYOUT.darwin.framework));
  await runOrThrow(runTool, SYSTEM_TOOL.codesign, ['--force', '--deep', '--sign', '-', app]);
  await runOrThrow(runTool, SYSTEM_TOOL.codesign, ['--verify', '--deep', '--strict', app]);
}

/** Replaces whatever is at `to` with `from`, in one rename where the disk allows it. */
export async function moveIntoPlace(from: string, to: string, runTool: RunTool): Promise<void> {
  await rm(to, { recursive: true, force: true });
  await mkdir(dirname(to), { recursive: true });

  try {
    await replaceFile(from, to, { rename });
  } catch (error) {
    // The Orchestrator data folder and ~/Applications on different disks: copy with ditto, which keeps the bundle.
    if ((error as NodeJS.ErrnoException).code !== 'EXDEV') throw error;

    await runOrThrow(runTool, SYSTEM_TOOL.ditto, [from, to]);
    await rm(from, { recursive: true, force: true });
  }
}
