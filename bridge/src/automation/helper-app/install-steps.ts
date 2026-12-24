import { archiveSafeFileSystem } from '../../runtime/logseq-runtime.ts';
import { join } from 'node:path';
import { downloadElectron } from './electron-download.ts';
import { assembleMacApp, checkLayout, extractZip, moveIntoPlace, writeLoader } from './helper-assembly.ts';
import { HELPER_LIMIT, REMOVE_APP_FOLDER } from './helper-app-constants.ts';
import { writeRecord } from './helper-files.ts';
import { installedPath, stagedRoot } from './helper-paths.ts';
import type { HelperPaths, HelperSystem } from './helper-paths.ts';
import type { ElectronAsset, HelperAppDeps, HelperProgress } from './types.ts';
import { checkZipEntries } from './zip-safety.ts';
import { listZipEntries } from './zip-entries.ts';

/** Electron apps hold `.asar` archives: see archiveSafeFileSystem. */
const { mkdir, rm } = archiveSafeFileSystem();

export type InstallStep = {
  dependencies: HelperAppDeps;
  paths: HelperPaths;
  system: HelperSystem;
  asset: ElectronAsset;
};
export type ReportProgress = (progress: HelperProgress) => void;

/** Downloads the pinned zip and checks its fingerprint and every path in it. */
export async function fetchCheckedZip(step: InstallStep, report: ReportProgress): Promise<string> {
  const { dependencies, paths, asset } = step;
  const zip = join(paths.downloads, asset.name);
  const totalBytes = asset.size;
  await mkdir(paths.downloads, { recursive: true });
  report({ phase: 'downloading', bytes: 0, totalBytes });
  await downloadElectron({
    url: `${dependencies.downloadBase}/v${dependencies.manifest.version}/${asset.name}`,
    asset,
    file: zip,
    fetch: dependencies.fetch,
    timeoutMs: HELPER_LIMIT.downloadTimeoutMs,
    onBytes: (bytes) => report({ phase: 'downloading', bytes, totalBytes }),
  });
  report({ phase: 'checking', bytes: totalBytes, totalBytes });
  checkZipEntries(await listZipEntries(zip, HELPER_LIMIT.maxZipEntries), HELPER_LIMIT.maxUnpackedBytes);
  return zip;
}

function windowsRoot(): { windowsRoot?: string } {
  const root = process.env.SystemRoot;
  return root ? { windowsRoot: root } : {};
}

/** Unpacks, adds the loader (and on macOS names, secures and signs the app), then moves it into place. */
export async function assembleAndPlace(step: InstallStep, zip: string, report: ReportProgress): Promise<void> {
  const { dependencies, paths, system, asset } = step;
  const { version } = dependencies.manifest;
  const done = { bytes: asset.size, totalBytes: asset.size };
  report({ phase: 'extracting', ...done });
  await extractZip({ zip, into: paths.staging, system, ...windowsRoot() }, dependencies.runTool);
  const staged = stagedRoot(paths, system);
  await checkLayout(staged, system);
  report({ phase: 'assembling', ...done });
  await writeLoader(staged, system, {
    loaderScript: dependencies.loaderScript,
    locationFile: paths.locationFile,
    version,
  });
  if (system === 'darwin') await assembleMacApp(staged, dependencies.runTool);
  // One Electron release at a time: an update replaces the old folder.
  else await rm(paths.runtimes, REMOVE_APP_FOLDER);

  const target = installedPath(paths, system, version);
  await moveIntoPlace(staged, target, dependencies.runTool);
  await writeRecord(paths.record, { version, path: target, installedAt: new Date().toISOString() });
}
