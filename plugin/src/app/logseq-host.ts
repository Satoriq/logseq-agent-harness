import {
  askForBridgeWindow,
  createLogseqBridgeClient,
  probeLogseqBridge,
  requestBridgeToken,
} from './logseq-bridge-client.ts';
import type { BridgeProbe } from './logseq-bridge-client.ts';
import { bridgeGraphName } from './bridge-privacy-sync.ts';
import { BridgeWindow, readWindowId } from './bridge-window.ts';
import type { BridgeWindowRequest } from './bridge-window.ts';
import {
  errorDocumentPath,
  fileExists,
  anyFileExists,
  findDesktopApi,
  homeFolder,
  loginServiceFiles,
  readSetupResult,
} from './bridge-service/desktop-api.ts';
import { BRIDGE_SERVICE_LIMIT, BRIDGE_SERVICE_TEXT } from './bridge-service/bridge-service-constants.ts';
import { BridgeService } from './bridge-service/index.ts';
import { openWithSetupLink } from './bridge-service/linux-setup-link.ts';
import { errorMessage } from '../../../core/src/shared/errors.ts';
import type { WindowReply } from '../../../core/src/contracts/bridge-window.ts';
import type { BridgeReport, BridgeSelfAction } from './bridge-service/types.ts';
import { BRIDGE_UPDATE_MESSAGE, BridgeUpdateNotice } from './bridge-update-notice.ts';
import { bridgeSetupCommands, pluginResourceResolver, SETUP_RESULT_FILE } from './bridge-setup.ts';
import type { BridgeSetupCommands } from './bridge-setup.ts';
import { readPluginSettings } from './plugin-shell-settings/index.ts';
import type { PluginSettings } from './plugin-shell-settings/index.ts';
import { ensurePluginPrivacySnapshotForGraph } from '../engine/privacy-store/index.ts';
import type { PluginPrivacySnapshot } from '../engine/privacy-store/index.ts';
import { copyTextFromFocused } from '../shared/dom/clipboard.ts';
import { wait } from '../shared/wait.ts';
import { isTokenRefused } from '../transport/bridge-client/bridge-error.ts';
import type { BridgeClient } from '../transport/bridge-client/index.ts';
import type { BridgeClientOptions } from '../transport/bridge-client/types.ts';

/** What the plugin reads from Logseq itself, always as it is now. */

export function currentSettings(): PluginSettings {
  return readPluginSettings(logseq.settings);
}

/** Whether the Bridge works for this window of Logseq. */
export const bridgeWindow: BridgeWindow = new BridgeWindow({ id: readWindowId(), ask: askAboutThisWindow });

async function askAboutThisWindow({ token, ...choice }: BridgeWindowRequest): Promise<WindowReply | null> {
  const [graph, path] = await Promise.all([activeGraphName(), activeGraphFolder()]);
  const settings = { ...currentSettings(), ...(token ? { bridgeToken: token } : {}) };
  const place = graph ? { graph: bridgeGraphName(graph), ...(path ? { path } : {}) } : {};
  return askForBridgeWindow(settings, bridgeWindow.id, { ...place, ...choice });
}

/** The palette command, which works in every window, also where the settings page has no Bridge buttons. */
export async function useBridgeHere(): Promise<void> {
  try {
    await bridgeWindow.take();
    await logseq.UI.showMsg(BRIDGE_SERVICE_TEXT.finished.take, 'success');
  } catch (error) {
    const reason = errorMessage(error, BRIDGE_SERVICE_TEXT.unknownError);
    await logseq.UI.showMsg(`${BRIDGE_SERVICE_TEXT.failed.take}: ${reason}`, 'warning');
  }
}

/** A window without the Bridge asks often, so it notices soon when the user chose it in another window. */
export function watchForBridge(signal: AbortSignal): void {
  const timer = setInterval(() => {
    if (bridgeWindow.other) void bridgeWindow.check();
  }, BRIDGE_SERVICE_LIMIT.otherWindowPollMs);
  signal.addEventListener('abort', () => clearInterval(timer));
}

/**
 * The panel opens in this window, so the Bridge works for it from now on. A Bridge that does not answer is no
 * reason to keep the panel closed: the panel itself says so.
 */
export async function bringBridgeHere(): Promise<void> {
  await bridgeWindow.take().catch(() => undefined);
}

/** Null without a Bridge, and while the Bridge works for another window. */
export function currentBridgeClient(
  options: Pick<BridgeClientOptions, 'prepareSend' | 'prepareSave'> = {},
): BridgeClient | null {
  return bridgeWindow.other ? null : createLogseqBridgeClient(currentSettings(), { ...options, window: bridgeWindow });
}

export function currentBridgeProbe(): Promise<BridgeProbe> {
  return probeLogseqBridge(currentSettings());
}

export function currentBridgeSetup(): BridgeSetupCommands {
  // `url` is missing from the plugin API's types; Logseq 2.0.4 puts the plugin's local folder there.
  const { url } = logseq.baseInfo as { url?: unknown };
  return bridgeSetupCommands(
    pluginResourceResolver(url, (resource) => logseq.resolveResourceFullUrl(resource)),
    globalThis.navigator?.platform,
    globalThis.navigator?.userAgent,
  );
}

export async function openErrorLogs(): Promise<void> {
  const api = findDesktopApi(globalThis.parent);
  const path = errorDocumentPath(globalThis.parent, currentBridgeSetup().platform);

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
      ? `Could not open Errors.md. Check that the updated Bridge has started and a Markdown editor is installed. File location · ${
          path
        }`
      : 'Open Errors.md in the logs folder of your Bridge data directory.',
    'warning',
  );
}

/** For the state of the Bridge itself, which every window may ask about. */
function serviceClient(bridgeToken?: string): BridgeClient | null {
  return createLogseqBridgeClient({ ...currentSettings(), ...(bridgeToken ? { bridgeToken } : {}) });
}

async function bridgeReport(bridgeToken?: string): Promise<BridgeReport> {
  const bridge = serviceClient(bridgeToken);
  if (!bridge) return 'refused';

  try {
    const [health, agent] = await Promise.all([bridge.health(), bridge.agentStatus(), bridgeWindow.check()]);
    return {
      version: health.version ?? null,
      agent,
      ...(health.epoch ? { epoch: health.epoch } : {}),
      windows: bridgeWindow.windows.map((window) => ({ ...window, isHere: window.id === bridgeWindow.id })),
      ...(bridgeWindow.other ? { otherWindow: bridgeWindow.other } : {}),
    };
  } catch (error) {
    // An older Bridge runs fine without this answer.
    return isTokenRefused(error) ? 'refused' : { version: null, agent: null };
  }
}

async function controlBridge(action: BridgeSelfAction): Promise<void> {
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
export function createBridgeService(
  onChanged: () => void,
  documents: () => readonly Document[],
): BridgeService | undefined {
  const { serviceFiles, start, install, uninstall, platform, terminal } = currentBridgeSetup();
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
  return new BridgeService({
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
    probe: currentBridgeProbe,
    report: bridgeReport,
    control: controlBridge,
    requestToken: (secret) => requestBridgeToken(currentSettings(), secret),
    // A changed token rebuilds the panel with its new connection.
    saveToken: (bridgeToken) => logseq.updateSettings({ bridgeToken }),
    takeWindow: (token) => bridgeWindow.take(token),
    moveToWindow: (id) => bridgeWindow.moveTo(id),
    notify: (message) => void logseq.UI.showMsg(message, 'success'),
    onChanged,
    wait,
  });
}

const UPDATE_NOTICE = { key: 'logseq-ai-bridge-update', timeoutMs: 0 } as const;

/**
 * Starts watching for a Bridge older than this plugin; returns how to stop. With the buttons it follows their
 * state, so a reinstall also ends the notice. Elsewhere it looks once, when the plugin starts.
 */
export function watchBridgeUpdate(service: BridgeService | undefined): () => void {
  const { key, timeoutMs: timeout } = UPDATE_NOTICE;
  const notice = new BridgeUpdateNotice({
    message: service ? BRIDGE_UPDATE_MESSAGE.withButtons : BRIDGE_UPDATE_MESSAGE.withCommands,
    show: (message) => void logseq.UI.showMsg(message, 'warning', { key, timeout }),
    close: () => logseq.UI.closeMsg(key),
  });

  if (!service) {
    void bridgeReport().then((report) => notice.update(report === 'refused' ? null : report.version));
    return () => notice.close();
  }

  const unsubscribe = service.subscribe(({ version }) => notice.update(version));
  // Each open Logseq window keeps a session alive, even when its panel is closed.
  const tick = () => void service.maintain().catch(() => undefined);
  tick();
  const heartbeat = setInterval(tick, BRIDGE_SERVICE_LIMIT.heartbeatMs);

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
