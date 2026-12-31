import type {
  HelperInstallPhase,
  HelperProgress,
  HelperSettings,
  HelperStatus,
  LinuxSandbox,
} from '../../../../core/src/contracts/helper-app.ts';
import type { PinnedRelease, RunTool } from '../../runtime/pinned-archive/types.ts';

export type { HelperInstallPhase, HelperProgress, HelperStatus, LinuxSandbox };

/** What an install leaves behind, read back by `status`. */
export type HelperInstallRecord = { version: string; path: string; installedAt: string };

/** Starts the installed helper (the app on macOS, the Electron folder elsewhere), detached. */
export type LaunchHelper = (root: string, background: boolean) => void;

export type HelperAppDeps = {
  platform: string;
  arch: string;
  home: string;
  /** The Orchestrator data folder. */
  dataRoot: string;
  /** The helper's main script, which `helper-location.json` points at. */
  helperMain: string;
  /** This Orchestrator's address, which the helper connects to. */
  orchestratorUrl: string;
  /** The loader shipped beside `bin/`, copied into Electron's `resources/app/`. */
  loaderScript: string;
  manifest: PinnedRelease;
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
   * at this Orchestrator, its address and this plugin's helper files, which a plugin update may have moved.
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
