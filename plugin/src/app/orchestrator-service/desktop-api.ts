import { isRecord } from '../../../../core/src/shared/guards.ts';
import { parseJson } from '../../shared/json-utils.ts';
import type { OrchestratorSetupPlatform } from '../orchestrator-setup.ts';

const LOGSEQ_FOLDER = /^((?:[A-Za-z]:)?\/.+)\/\.logseq\/?$/u;
const BACKSLASH = /\\/g;
/** In the home folder. The Orchestrator writes one of them when it is installed (`orchestrator/src/automation`). */
const LOGIN_SERVICE_FILES: Readonly<Record<OrchestratorSetupPlatform, readonly string[]>> = {
  macos: ['Library/LaunchAgents/local.logseq-ai.orchestrator.plist'],
  linux: ['.config/systemd/user/logseq-ai-orchestrator.service', '.config/autostart/logseq-ai-orchestrator.desktop'],
  windows: ['AppData/Roaming/Microsoft/Windows/Start Menu/Programs/Startup/logseq-ai-orchestrator.cmd'],
  unknown: [],
};
const FUNCTIONS = ['openPath', 'writeFileBytes', 'doAction'] as const;
const TRANSIT_QUOTE = "~#'";

/**
 * Parts of the desktop API of Logseq's own page (2.0.4: `resources/js/preload.js`). They are not in the
 * plugin API, so a Logseq update may remove them; the copyable commands stay as the fallback.
 */
export type DesktopApi = {
  openPath: (path: string) => Promise<void>;
  writeFileBytes: (path: string, bytes: Uint8Array) => void;
  /** Runs one of Logseq's own file actions, such as `['stat', path]`. */
  doAction: (action: readonly string[]) => Promise<unknown>;
};

/** Logseq's desktop API when this version still has what the one-click Orchestrator buttons need. */
export function findDesktopApi(logseqWindow: unknown): DesktopApi | undefined {
  const api = isRecord(logseqWindow) ? logseqWindow.apis : undefined;
  if (!isRecord(api) || FUNCTIONS.some((name) => typeof api[name] !== 'function')) return undefined;

  return api as DesktopApi;
}

/** The user's home folder, with forward slashes, worked out from Logseq's own `~/.logseq` folder. */
export function homeFolder(logseqWindow: unknown, platform: OrchestratorSetupPlatform): string | null {
  const core = isRecord(logseqWindow) ? logseqWindow.LSPluginCore : undefined;
  const options = isRecord(core) ? core.options : undefined;
  const logseqFolder = isRecord(options) ? options.dotConfigRoot : undefined;
  if (typeof logseqFolder !== 'string') return null;

  const path = platform === 'windows' ? logseqFolder.replace(BACKSLASH, '/') : logseqFolder;
  return LOGSEQ_FOLDER.exec(path)?.[1] ?? null;
}

/**
 * The files that start the Orchestrator at login. Where a user has moved such a folder, an installed Orchestrator that is
 * off just looks like one that is not installed.
 */
export function loginServiceFiles(logseqWindow: unknown, platform: OrchestratorSetupPlatform): string[] {
  const home = homeFolder(logseqWindow, platform);
  return home === null ? [] : LOGIN_SERVICE_FILES[platform].map((file) => `${home}/${file}`);
}

/** Logseq answers `stat` with nothing for a file that does not exist. */
export async function fileExists(api: DesktopApi, file: string): Promise<boolean> {
  const details = await api.doAction(['stat', file]).catch(() => null);
  return details !== null && details !== undefined;
}

/** Logseq Desktop 2.0.4 wraps readFile text and missing files in a Transit JSON scalar. */
export async function readDesktopFile(api: Pick<DesktopApi, 'doAction'>, file: string): Promise<string | null> {
  const result = await api.doAction(['readFile', file]);
  if (typeof result !== 'string') return null;
  if (!result.startsWith('[')) return result;

  const parsed = parseJson(result);
  if (!Array.isArray(parsed) || parsed.length !== 2 || parsed[0] !== TRANSIT_QUOTE) return result;

  return typeof parsed[1] === 'string' ? parsed[1] : null;
}

export async function readSetupResult(
  api: Pick<DesktopApi, 'doAction'>,
  file: string,
  readResource: () => Promise<string>,
): Promise<string> {
  const text = await readDesktopFile(api, file).catch(() => null);
  return (text ?? (await readResource())).trim();
}

// Resolve locally so even a stopped orchestrator's log can be opened. Never open a provider-supplied path.
export function errorDocumentPath(host: unknown, platform: OrchestratorSetupPlatform): string | null {
  const home = homeFolder(host, platform);
  if (!home || platform === 'unknown') return null;

  const folder = platform === 'macos' ? 'Library/Application Support' : '.local/share';
  const file = `${home}/${folder}/logseq-ai/logs/Errors.md`;
  // As Windows writes a path: it is opened with a Windows program and shown to the user.
  return platform === 'windows' ? file.replaceAll('/', '\\') : file;
}

export async function anyFileExists(api: DesktopApi, files: readonly string[]): Promise<boolean> {
  return (await Promise.all(files.map((file) => fileExists(api, file)))).includes(true);
}
