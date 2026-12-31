import {
  askForOrchestratorWindow,
  createLogseqOrchestratorClient,
  probeLogseqOrchestrator,
  requestOrchestratorToken,
} from './logseq-orchestrator-client.ts';
import type { OrchestratorProbe } from './logseq-orchestrator-client.ts';
import { orchestratorGraphName } from './orchestrator-privacy-sync.ts';
import { OrchestratorWindow, readWindowId } from './orchestrator-window.ts';
import type { OrchestratorWindowRequest } from './orchestrator-window.ts';
import {
  errorDocumentPath,
  fileExists,
  anyFileExists,
  findDesktopApi,
  homeFolder,
  loginServiceFiles,
  readSetupResult,
} from './orchestrator-service/desktop-api.ts';
import {
  ORCHESTRATOR_SERVICE_LIMIT,
  ORCHESTRATOR_SERVICE_TEXT,
} from './orchestrator-service/orchestrator-service-constants.ts';
import { OrchestratorService } from './orchestrator-service/index.ts';
import { openWithSetupLink } from './orchestrator-service/linux-setup-link.ts';
import { errorMessage } from '../../../core/src/shared/errors.ts';
import type { WindowReply } from '../../../core/src/contracts/orchestrator-window.ts';
import type { OrchestratorReport, OrchestratorSelfAction } from './orchestrator-service/types.ts';
import { ORCHESTRATOR_UPDATE_MESSAGE, OrchestratorUpdateNotice } from './orchestrator-update-notice.ts';
import { orchestratorSetupCommands, pluginResourceResolver, SETUP_RESULT_FILE } from './orchestrator-setup.ts';
import type { OrchestratorSetupCommands } from './orchestrator-setup.ts';
import { readPluginSettings } from './plugin-shell-settings/index.ts';
import type { PluginSettings } from './plugin-shell-settings/index.ts';
import { ensurePluginPrivacySnapshotForGraph } from '../engine/privacy-store/index.ts';
import type { PluginPrivacySnapshot } from '../engine/privacy-store/index.ts';
import { copyTextFromFocused } from '../shared/dom/clipboard.ts';
import { wait } from '../shared/wait.ts';
import { isTokenRefused } from '../transport/orchestrator-client/orchestrator-error.ts';
import type { OrchestratorClient } from '../transport/orchestrator-client/index.ts';
import type { OrchestratorClientOptions } from '../transport/orchestrator-client/types.ts';

/** What the plugin reads from Logseq itself, always as it is now. */

export function currentSettings(): PluginSettings {
  return readPluginSettings(logseq.settings);
}

/** Whether the Orchestrator works for this window of Logseq. */
export const orchestratorWindow: OrchestratorWindow = new OrchestratorWindow({
  id: readWindowId(),
  ask: askAboutThisWindow,
});

async function askAboutThisWindow({ token, ...choice }: OrchestratorWindowRequest): Promise<WindowReply | null> {
  const [graph, path] = await Promise.all([activeGraphName(), activeGraphFolder()]);
  const settings = { ...currentSettings(), ...(token ? { orchestratorToken: token } : {}) };
  const place = graph ? { graph: orchestratorGraphName(graph), ...(path ? { path } : {}) } : {};
  return askForOrchestratorWindow(settings, orchestratorWindow.id, { ...place, ...choice });
}

/** The palette command, which works in every window, also where the settings page has no Orchestrator buttons. */
export async function useOrchestratorHere(): Promise<void> {
  try {
    await orchestratorWindow.take();
    await logseq.UI.showMsg(ORCHESTRATOR_SERVICE_TEXT.finished.take, 'success');
  } catch (error) {
    const reason = errorMessage(error, ORCHESTRATOR_SERVICE_TEXT.unknownError);
    await logseq.UI.showMsg(`${ORCHESTRATOR_SERVICE_TEXT.failed.take}: ${reason}`, 'warning');
  }
}

/** A window without the Orchestrator asks often, so it notices soon when the user chose it in another window. */
export function watchForOrchestrator(signal: AbortSignal): void {
  const timer = setInterval(() => {
    if (orchestratorWindow.other) void orchestratorWindow.check();
  }, ORCHESTRATOR_SERVICE_LIMIT.otherWindowPollMs);
  signal.addEventListener('abort', () => clearInterval(timer));
}

/**
 * The panel opens in this window, so the Orchestrator works for it from now on. An Orchestrator that does not answer is no
 * reason to keep the panel closed: the panel itself says so.
 */
export async function bringOrchestratorHere(): Promise<void> {
  await orchestratorWindow.take().catch(() => undefined);
}

/** Null without an Orchestrator, and while the Orchestrator works for another window. */
export function currentOrchestratorClient(
  options: Pick<OrchestratorClientOptions, 'prepareSend' | 'prepareSave'> = {},
): OrchestratorClient | null {
  return orchestratorWindow.other
    ? null
    : createLogseqOrchestratorClient(currentSettings(), { ...options, window: orchestratorWindow });
}

export function currentOrchestratorProbe(): Promise<OrchestratorProbe> {
  return probeLogseqOrchestrator(currentSettings());
}

export function currentOrchestratorSetup(): OrchestratorSetupCommands {
  // `url` is missing from the plugin API's types; Logseq 2.0.4 puts the plugin's local folder there.
  const { url } = logseq.baseInfo as { url?: unknown };
  return orchestratorSetupCommands(
    pluginResourceResolver(url, (resource) => logseq.resolveResourceFullUrl(resource)),
    globalThis.navigator?.platform,
    globalThis.navigator?.userAgent,
  );
}

export async function openErrorLogs(): Promise<void> {
  const api = findDesktopApi(globalThis.parent);
  const path = errorDocumentPath(globalThis.parent, currentOrchestratorSetup().platform);

  try {
    if (api && path && (await fileExists(api, path))) {
      const result: unknown = await api.openPath(path);
      if (!result) return;
    }
  } catch {
    // The file may be unavailable or have no associated editor.
  }

  void logseq.UI.showMsg(
    path
      ? `Could not open Errors.md. Check that the updated Orchestrator has started and a Markdown editor is installed. File location · ${
          path
        }`
      : 'Open Errors.md in the logs folder of your Orchestrator data directory.',
    'warning',
  );
}

/** For the state of the Orchestrator itself, which every window may ask about. */
function serviceClient(orchestratorToken?: string): OrchestratorClient | null {
  return createLogseqOrchestratorClient({ ...currentSettings(), ...(orchestratorToken ? { orchestratorToken } : {}) });
}

async function orchestratorReport(orchestratorToken?: string): Promise<OrchestratorReport> {
  const orchestrator = serviceClient(orchestratorToken);
  if (!orchestrator) return 'refused';

  try {
    const [health, agent] = await Promise.all([
      orchestrator.health(),
      orchestrator.agentStatus(),
      orchestratorWindow.check(),
    ]);
    return {
      version: health.version ?? null,
      agent,
      ...(health.epoch ? { epoch: health.epoch } : {}),
      windows: orchestratorWindow.windows.map((window) => ({ ...window, isHere: window.id === orchestratorWindow.id })),
      ...(orchestratorWindow.other ? { otherWindow: orchestratorWindow.other } : {}),
    };
  } catch (error) {
    // An older Orchestrator runs fine without this answer.
    return isTokenRefused(error) ? 'refused' : { version: null, agent: null };
  }
}

async function controlOrchestrator(action: OrchestratorSelfAction): Promise<void> {
  const isConfirmed = true;
  await serviceClient()?.agentAction(action, isConfirmed);
}

async function readSetupResource(): Promise<string> {
  const response = await fetch(logseq.resolveResourceFullUrl(SETUP_RESULT_FILE), { cache: 'no-store' });
  return response.text();
}

/**
 * The one-click buttons, where Logseq and this system can do them. Logseq's desktop API is on the parent page.
 * `documents` are the pages the panel can be on, for copying from the one in front.
 */
export function createOrchestratorService(
  onChanged: () => void,
  documents: () => readonly Document[],
): OrchestratorService | undefined {
  const { serviceFiles, start, install, uninstall, platform, terminal } = currentOrchestratorSetup();
  const desktopApi = findDesktopApi(globalThis.parent);
  if (!desktopApi || !serviceFiles || install === null) return undefined;

  const loginServices = loginServiceFiles(globalThis.parent, platform);
  const linuxLink = {
    api: desktopApi,
    home: homeFolder(globalThis.parent, platform),
    // Logseq's window asks the user before it opens a link that is not a web page.
    openLink: (url: string) => void globalThis.parent.open(url),
    wait,
  };
  return new OrchestratorService({
    files: serviceFiles,
    setupCommand: { platform, terminal, text: install + (platform === 'windows' ? ' -NoToken' : ' --no-token') },
    commands: { ...(start ? { start } : {}), ...(uninstall ? { uninstall } : {}) },
    copyCommand: (text) => copyTextFromFocused(documents(), text),
    openApp: async (path, visible) => {
      if (platform === 'linux') return openWithSetupLink(path, linuxLink, visible);

      const error: unknown = await desktopApi.openPath(path);
      if (typeof error === 'string' && error) throw new Error(error);
    },
    writeFile: (path, text) => desktopApi.writeFileBytes(path, new TextEncoder().encode(text)),
    readResult: () => readSetupResult(desktopApi, serviceFiles.apps.resultFile, readSetupResource),
    isInstalled: () => anyFileExists(desktopApi, loginServices),
    probe: currentOrchestratorProbe,
    report: orchestratorReport,
    control: controlOrchestrator,
    requestToken: (secret) => requestOrchestratorToken(currentSettings(), secret),
    // A changed token rebuilds the panel with its new connection.
    saveToken: (orchestratorToken) => logseq.updateSettings({ orchestratorToken }),
    takeWindow: (token) => orchestratorWindow.take(token),
    moveToWindow: (id) => orchestratorWindow.moveTo(id),
    notify: (message) => void logseq.UI.showMsg(message, 'success'),
    onChanged,
    wait,
  });
}

const UPDATE_NOTICE = { key: 'logseq-ai-orchestrator-update', timeoutMs: 0 } as const;

/**
 * Starts watching for an Orchestrator older than this plugin; returns how to stop. With the buttons it follows their
 * state, so a reinstall also ends the notice. Elsewhere it looks once, when the plugin starts.
 */
export function watchOrchestratorUpdate(service: OrchestratorService | undefined): () => void {
  const { key, timeoutMs: timeout } = UPDATE_NOTICE;
  const notice = new OrchestratorUpdateNotice({
    message: service ? ORCHESTRATOR_UPDATE_MESSAGE.withButtons : ORCHESTRATOR_UPDATE_MESSAGE.withCommands,
    show: (message) => void logseq.UI.showMsg(message, 'warning', { key, timeout }),
    close: () => logseq.UI.closeMsg(key),
  });

  if (!service) {
    void orchestratorReport().then((report) => notice.update(report === 'refused' ? null : report.version));
    return () => notice.close();
  }

  const unsubscribe = service.subscribe(({ version }) => notice.update(version));
  // Each open Logseq window keeps a session alive, even when its panel is closed.
  const tick = () => void service.maintain().catch(() => undefined);
  tick();
  const heartbeat = setInterval(tick, ORCHESTRATOR_SERVICE_LIMIT.heartbeatMs);

  return () => {
    clearInterval(heartbeat);
    unsubscribe();
    notice.close();
  };
}

export async function activeGraphName(): Promise<string | null> {
  const graph = await logseq.App.getCurrentGraph().catch(() => null);
  return typeof graph?.name === 'string' && graph.name.trim() !== '' ? graph.name : null;
}

/** The open graph's own folder on this computer, when Logseq says which one it is. */
export async function activeGraphFolder(): Promise<string | undefined> {
  const graph = await logseq.App.getCurrentGraph().catch(() => null);
  return typeof graph?.path === 'string' && graph.path !== '' ? graph.path : undefined;
}

/** The block being typed in, true when Logseq only says that something is, false when nothing is. */
export async function editingState(): Promise<string | boolean> {
  const editing = await logseq.Editor.checkEditing();
  return typeof editing === 'string' ? editing : editing === true;
}

/** The block being typed in, when Logseq says which one it is. */
export async function editedBlock(): Promise<string | null> {
  const editing = await editingState();
  return typeof editing === 'string' ? editing : null;
}

/** The graph's privacy lists; a graph opened for the first time gets the default ones. */
export function loadPrivacySnapshot(graph: string): Promise<PluginPrivacySnapshot> {
  return ensurePluginPrivacySnapshotForGraph(logseq.FileStorage, graph);
}
