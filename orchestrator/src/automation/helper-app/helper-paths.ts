import { join } from 'node:path';
import { ELECTRON_LAYOUT, HELPER_FILE, HELPER_FOLDER, MACOS_APP } from './helper-app-constants.ts';

/** Where the helper's files go. Everything but the macOS app stays in the Orchestrator data folder. */
export type HelperPaths = {
  folder: string;
  downloads: string;
  /** Extracted and assembled here first, then moved into place in one rename. */
  staging: string;
  /** Windows and Linux: the folder holding one Electron release. */
  runtimes: string;
  locationFile: string;
  tokenFile: string;
  settingsFile: string;
  record: string;
  lock: string;
  /** macOS: the app the user sees in their Applications folder. */
  macApp: string;
};

export type HelperSystem = 'darwin' | 'win32' | 'linux';

export function isHelperSystem(platform: string): platform is HelperSystem {
  return platform === 'darwin' || platform === 'win32' || platform === 'linux';
}

export function helperPaths(dataRoot: string, home: string): HelperPaths {
  const folder = join(dataRoot, HELPER_FOLDER.root);
  return {
    folder,
    downloads: join(folder, HELPER_FOLDER.downloads),
    staging: join(folder, HELPER_FOLDER.staging),
    runtimes: join(folder, HELPER_FOLDER.runtime),
    locationFile: join(folder, HELPER_FILE.location),
    tokenFile: join(folder, HELPER_FILE.token),
    settingsFile: join(folder, HELPER_FILE.settings),
    record: join(folder, HELPER_FILE.record),
    lock: join(folder, HELPER_FILE.lock),
    macApp: join(home, MACOS_APP.folder, MACOS_APP.bundle),
  };
}

/** Where one Electron release ends up: the app on macOS, a versioned folder elsewhere. */
export function installedPath(paths: HelperPaths, system: HelperSystem, version: string): string {
  return system === 'darwin' ? paths.macApp : join(paths.runtimes, `electron-${version}`);
}

/** The folder in the extracted zip that is moved into place. */
export function stagedRoot(paths: HelperPaths, system: HelperSystem): string {
  return system === 'darwin' ? join(paths.staging, ELECTRON_LAYOUT.darwin.bundle) : paths.staging;
}

/** The program inside a release folder (or app). */
export function executableIn(root: string, system: HelperSystem): string {
  return join(root, ...ELECTRON_LAYOUT[system].executable);
}

/** Electron's `resources` folder inside a release folder (or app). */
export function resourcesIn(root: string, system: HelperSystem): string {
  return join(root, ...ELECTRON_LAYOUT[system].resources);
}
