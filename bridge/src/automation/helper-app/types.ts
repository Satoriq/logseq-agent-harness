import type {
  HelperInstallPhase,
  HelperProgress,
  HelperSettings,
  HelperStatus,
  LinuxSandbox,
} from '../../../../core/src/contracts/helper-app.ts';

/** One release zip of Electron for one system, as pinned in the repo. */
export type ElectronAsset = { name: string; size: number; sha256: string };

/** The pinned Electron release. `assets` is keyed by `<platform>-<arch>`, as Node names them. */
export type ElectronManifest = { version: string; assets: Readonly<Record<string, ElectronAsset>> };

export type { HelperInstallPhase, HelperProgress, HelperStatus, LinuxSandbox };

/** What an install leaves behind, read back by `status`. */
export type HelperInstallRecord = { version: string; path: string; installedAt: string };

export type ToolRun = { ok: boolean; stdout: string; stderr: string };

/** Runs a system program with fixed arguments, never through a shell, with a minimal environment. */
export type RunTool = (program: string, args: readonly string[]) => Promise<ToolRun>;

/** Starts the installed helper (the app on macOS, the Electron folder elsewhere), detached. */
export type LaunchHelper = (root: string, background: boolean) => void;

export type HelperAppDeps = {
  platform: string;
  arch: string;
  home: string;
  /** The Bridge data folder. */
  dataRoot: string;
  /** The helper's main script, which `helper-location.json` points at. */
  helperMain: string;
  /** This Bridge's address, which the helper connects to. */
  bridgeUrl: string;
  /** The loader shipped beside `bin/`, copied into Electron's `resources/app/`. */
  loaderScript: string;
  manifest: ElectronManifest;
  /** Where the release zips are downloaded from; only tests change it. */
  downloadBase: string;
  fetch: typeof fetch;
  runTool: RunTool;
  /** Facts about the Linux sandbox; absent elsewhere. */
  linuxSandbox?: (runtime: string) => Promise<LinuxSandbox>;
};

/** The panel and the CLI can ask for exactly these actions; installing and removing need the user's click. */
export type HelperAppControl = {
  status: () => Promise<HelperStatus>;
  /** Starts an install, or joins the one already running, and resolves when it ends. */
  install: (onProgress?: (progress: HelperProgress) => void) => Promise<HelperStatus>;
  /** Deletes the app, its token and its location file. Its settings stay for a later install. */
  remove: () => Promise<HelperStatus>;
  /**
   * When installed: loads the helper's token (making one the first time) and points `helper-location.json`
   * at this Bridge, its address and this plugin's helper files, which a plugin update may have moved.
   */
  prepare: () => Promise<void>;
  /**
   * Whether a presented token is the helper's. A token another process wrote (`helper install` in a terminal)
   * is read from its file on the first mismatch.
   */
  matchesToken: (token: string) => Promise<boolean>;
  /** Replaces the token; the running helper reads the new one when it reconnects. */
  renewToken: () => Promise<void>;
  settings: () => Promise<HelperSettings>;
  saveSettings: (settings: HelperSettings) => Promise<HelperSettings>;
};
