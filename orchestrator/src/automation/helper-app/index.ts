import { archiveSafeFileSystem } from '../../runtime/logseq-runtime.ts';
import { homedir } from 'node:os';
import { fileURLToPath } from 'node:url';
import type { HelperSettings } from '../../../../core/src/contracts/helper-app.ts';
import { tokenEquals } from '../../security/token-authentication/index.ts';
import { ELECTRON_MANIFEST } from './electron-manifest.ts';
import { ELECTRON_DOWNLOAD_BASE, HELPER_TEXT, REMOVE_APP_FOLDER } from './helper-app-constants.ts';
import {
  readLocation,
  readRecord,
  readSettings,
  readToken,
  writeLocation,
  writeNewToken,
  writeSettings,
} from './helper-files.ts';
import { helperPaths, isHelperSystem } from './helper-paths.ts';
import type { HelperPaths, HelperSystem } from './helper-paths.ts';
import { acquireInstallLock, isProcessAlive } from './install-lock.ts';
import { assembleAndPlace, fetchCheckedZip } from './install-steps.ts';
import type { InstallStep } from './install-steps.ts';
import { checkLinuxSandbox } from './linux-sandbox.ts';
import { realLaunchHelper } from './system-tools.ts';
import { realRunTool } from '../../runtime/pinned-archive/run-tool.ts';
import type { PinnedAsset } from '../../runtime/pinned-archive/types.ts';
import type {
  HelperAppControl,
  HelperAppDeps,
  HelperProgress,
  LinuxSandbox,
  HelperStatus,
  LaunchHelper,
} from './types.ts';

/** Electron apps hold `.asar` archives: see archiveSafeFileSystem. */
const { mkdir, rm } = archiveSafeFileSystem();

export type { HelperAppControl, HelperProgress, HelperStatus, LaunchHelper } from './types.ts';

/** Runtime assets beside `bin/`, staged with the Orchestrator into the plugin. */
export const HELPER_LOADER_SCRIPT = fileURLToPath(new URL('../../../scripts/helper-loader.cjs', import.meta.url));
/** The helper's own code, built into `plugin/helper/` by the plugin build. */
export const HELPER_MAIN_SCRIPT = fileURLToPath(new URL('../../../../helper/main.js', import.meta.url));

function errorText(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/**
 * The Logseq AI helper app: the official Electron release, downloaded by Node, checked against the pinned
 * SHA-256, unpacked by the system's own tools and turned into "Logseq AI" on this computer.
 */
class HelperApp implements HelperAppControl {
  readonly #dependencies: HelperAppDeps;
  readonly #paths: HelperPaths;
  readonly #system: HelperSystem | null;
  readonly #asset: PinnedAsset | undefined;
  readonly #listeners = new Set<(progress: HelperProgress) => void>();
  #progress: HelperProgress | null = null;
  #running: Promise<HelperStatus> | null = null;
  #token: string | null = null;

  constructor(dependencies: HelperAppDeps) {
    this.#dependencies = dependencies;
    this.#paths = helperPaths(dependencies.dataRoot, dependencies.home);
    this.#system = isHelperSystem(dependencies.platform) ? dependencies.platform : null;
    this.#asset = dependencies.manifest.assets[`${dependencies.platform}-${dependencies.arch}`];
  }

  async status(): Promise<HelperStatus> {
    const record = await readRecord(this.#paths.record);
    const pinnedVersion = this.#dependencies.manifest.version;
    const base = {
      supported: this.#system !== null && this.#asset !== undefined,
      pinnedVersion,
      downloadBytes: this.#asset?.size ?? 0,
      progress: this.#progress,
    };
    if (!record) return { ...base, installed: false, version: null, updateAvailable: false, path: null };

    const sandbox = await this.#linuxSandbox(record.path);
    return {
      ...base,
      installed: true,
      version: record.version,
      updateAvailable: record.version !== pinnedVersion,
      path: record.path,
      ...(sandbox ? { linuxSandbox: sandbox } : {}),
    };
  }

  install(onProgress?: (progress: HelperProgress) => void): Promise<HelperStatus> {
    if (onProgress) this.#listeners.add(onProgress);

    this.#running ??= this.#install().finally(() => {
      this.#running = null;
      this.#listeners.clear();
    });
    return this.#running;
  }

  async remove(): Promise<HelperStatus> {
    if (this.#running) throw new Error(HELPER_TEXT.installRunning);

    const release = await this.#lock();

    try {
      if (this.#system === 'darwin') await rm(this.#paths.macApp, { recursive: true, force: true });

      await rm(this.#paths.runtimes, REMOVE_APP_FOLDER);
      await rm(this.#paths.locationFile, { force: true });
      await rm(this.#paths.tokenFile, { force: true });
      await rm(this.#paths.record, { force: true });
      this.#token = null;
      this.#progress = null;
    } finally {
      await release();
    }

    return this.status();
  }

  async prepare(): Promise<void> {
    if (!(await readRecord(this.#paths.record))) return;

    this.#token = (await readToken(this.#paths.tokenFile)) ?? (await writeNewToken(this.#paths.tokenFile));
    const location = {
      main: this.#dependencies.helperMain,
      orchestratorUrl: this.#dependencies.orchestratorUrl,
      tokenFile: this.#paths.tokenFile,
      settingsFile: this.#paths.settingsFile,
    };
    const current = await readLocation(this.#paths.locationFile);
    if (JSON.stringify(current) !== JSON.stringify(location)) await writeLocation(this.#paths.locationFile, location);
  }

  async matchesToken(token: string): Promise<boolean> {
    if (this.#token !== null && tokenEquals(token, this.#token)) return true;

    this.#token = await readToken(this.#paths.tokenFile);
    return this.#token !== null && tokenEquals(token, this.#token);
  }

  async renewToken(): Promise<void> {
    if (!(await readRecord(this.#paths.record))) throw new Error(HELPER_TEXT.notInstalled);

    this.#token = await writeNewToken(this.#paths.tokenFile);
  }

  settings(): Promise<HelperSettings> {
    return readSettings(this.#paths.settingsFile);
  }

  async saveSettings(settings: HelperSettings): Promise<HelperSettings> {
    await mkdir(this.#paths.folder, { recursive: true });
    await writeSettings(this.#paths.settingsFile, settings);
    return settings;
  }

  async #linuxSandbox(runtime: string): Promise<LinuxSandbox | null> {
    const check = this.#dependencies.linuxSandbox;
    return this.#system === 'linux' && check ? check(runtime) : null;
  }

  #report(progress: HelperProgress): void {
    this.#progress = progress;
    for (const listener of this.#listeners) listener(progress);
  }

  /** Another process installing is a failure the panel must see, without touching that install's files. */
  async #lockOrReport(asset: PinnedAsset): Promise<() => Promise<void>> {
    try {
      return await this.#lock();
    } catch (error) {
      this.#report({ phase: 'failed', bytes: 0, totalBytes: asset.size, error: errorText(error) });
      throw error;
    }
  }

  async #lock(): Promise<() => Promise<void>> {
    await mkdir(this.#paths.folder, { recursive: true });
    return acquireInstallLock(this.#paths.lock, { pid: process.pid, isAlive: isProcessAlive });
  }

  async #install(): Promise<HelperStatus> {
    const system = this.#system;
    const asset = this.#asset;

    if (!system || !asset) {
      throw new Error(HELPER_TEXT.unsupported(`${this.#dependencies.platform}-${this.#dependencies.arch}`));
    }

    const step: InstallStep = { dependencies: this.#dependencies, paths: this.#paths, system, asset };
    const report = (progress: HelperProgress) => this.#report(progress);
    // Before the first await: the route answers right after starting, and the panel polls only while it sees this.
    report({ phase: 'downloading', bytes: 0, totalBytes: asset.size });
    const release = await this.#lockOrReport(asset);

    try {
      await assembleAndPlace(step, await fetchCheckedZip(step, report), report);
      await this.prepare();
      this.#report({ phase: 'finished', bytes: asset.size, totalBytes: asset.size });
    } catch (error) {
      this.#report({ phase: 'failed', bytes: 0, totalBytes: asset.size, error: errorText(error) });
      throw error;
    } finally {
      await rm(this.#paths.downloads, { recursive: true, force: true });
      await rm(this.#paths.staging, { recursive: true, force: true });
      await release();
    }

    return this.status();
  }
}

export function createHelperApp(dependencies: HelperAppDeps): HelperAppControl {
  return new HelperApp(dependencies);
}

export function defaultHelperAppDeps(dataRoot: string, orchestratorUrl: string): HelperAppDeps {
  const home = homedir();
  return {
    orchestratorUrl,
    platform: process.platform,
    arch: process.arch,
    home,
    dataRoot,
    helperMain: HELPER_MAIN_SCRIPT,
    loaderScript: HELPER_LOADER_SCRIPT,
    manifest: ELECTRON_MANIFEST,
    downloadBase: ELECTRON_DOWNLOAD_BASE,
    fetch: globalThis.fetch,
    runTool: realRunTool(home),
    linuxSandbox: checkLinuxSandbox,
  };
}

/** Starts the installed helper on this system; a system without the helper never gets one to start. */
export function helperLauncher(platform: string = process.platform): LaunchHelper {
  return isHelperSystem(platform) ? realLaunchHelper(platform) : () => undefined;
}
