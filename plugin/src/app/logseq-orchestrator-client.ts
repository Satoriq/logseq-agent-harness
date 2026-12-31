import { HTTP_STATUS } from '../../../core/src/contracts/http-status.ts';
import { WINDOW_PATH } from '../../../core/src/contracts/orchestrator-window.ts';
import type { WindowReply, WindowRequest } from '../../../core/src/contracts/orchestrator-window.ts';
import { recordWarning } from '../shared/warning-log/index.ts';
import { OrchestratorError } from '../transport/orchestrator-client/orchestrator-error.ts';
import { OrchestratorTransport } from '../transport/orchestrator-client/orchestrator-transport.ts';
import { readWorkLimits, WORK_DEFAULTS } from '../../../core/src/contracts/work-limits.ts';
import { MS_PER_SECOND } from '../../../core/src/shared/units.ts';
import type {} from '@logseq/libs';
import { OrchestratorClient } from '../transport/orchestrator-client/index.ts';
import type { HttpResult, ProxyRequest } from '../transport/orchestrator-client/index.ts';
import type { OrchestratorClientOptions } from '../transport/orchestrator-client/types';
import { parseJson } from '../shared/json-utils.ts';
import { ORCHESTRATOR_SERVICE_LIMIT } from './orchestrator-service/orchestrator-service-constants.ts';
import type { PluginSettings } from './plugin-shell-settings/index';

const TRAILING_SLASHES = /\/+$/;

const PROBE_TIMEOUT_MS = 2_000;

const LOCAL_ORCHESTRATOR_URL = /^http:\/\/127\.0\.0\.1:\d{2,5}\/?$/;

/** Safe, unauthenticated fact from `/v1/health`; it never exposes graph or chat data. */
export type OrchestratorProbe = {
  state: 'online' | 'offline' | 'invalid-url';
  url: string | null;
};

const DEFAULT_ORCHESTRATOR_URL = 'http://127.0.0.1:47615';

function orchestratorUrlFrom(settings: Pick<PluginSettings, 'orchestratorUrl'>): string | null {
  // Logseq can omit an untouched schema default from its raw settings object. Treat that as the
  // documented default, while an explicitly emptied field still remains invalid.
  const orchestratorUrl = (settings.orchestratorUrl ?? DEFAULT_ORCHESTRATOR_URL).trim();
  return LOCAL_ORCHESTRATOR_URL.test(orchestratorUrl) ? orchestratorUrl.replace(TRAILING_SLASHES, '') : null;
}

function logseqProxy(): ProxyRequest {
  return async (request) => {
    try {
      const response = await logseq.Net.request<string>({
        url: request.url,
        method: request.method as 'GET' | 'POST',
        headers: request.headers,
        ...(request.body !== undefined ? { body: request.body } : {}),
        responseType: 'text',
        timeout: request.timeoutMs,
      });
      return { status: response.status, json: parseJson(await response.text()) } satisfies HttpResult;
    } catch (error) {
      const errorResponse = (error as { response?: { status: number; text: () => Promise<string> } }).response;

      if (errorResponse) {
        return { status: errorResponse.status, json: parseJson(await errorResponse.text().catch(() => '')) };
      }

      throw error;
    }
  };
}

/**
 * For the routes that need no token. An empty one omits Authorization (see OrchestratorClient). It uses Logseq.Net
 * directly, so browser CORS/local-network policy cannot turn a healthy local process into a false "offline".
 */
function tokenlessClient(orchestratorUrl: string): OrchestratorClient {
  const client = new OrchestratorClient({ baseUrl: orchestratorUrl, token: '', proxy: logseqProxy() });
  client.mode = 'proxy';
  return client;
}

/** The panel's token from an Orchestrator that accepts the one-time secret; null while it is off, too old, or refuses. */
export async function requestOrchestratorToken(
  settings: Pick<PluginSettings, 'orchestratorUrl'>,
  secret: string,
): Promise<string | null> {
  const orchestratorUrl = orchestratorUrlFrom(settings);
  if (!orchestratorUrl) return null;

  try {
    return await tokenlessClient(orchestratorUrl).pair(secret, ORCHESTRATOR_SERVICE_LIMIT.requestTimeoutMs);
  } catch {
    // Expected until the Orchestrator is up; the caller asks again and reports when it gives up.
    return null;
  }
}

/**
 * Checks whether a local Orchestrator is listening even before the user has pasted its token. Health is
 * deliberately the only unauthenticated endpoint, so this is enough to avoid telling someone to
 * reinstall an Orchestrator that is already running.
 */
export async function probeLogseqOrchestrator(
  settings: Pick<PluginSettings, 'orchestratorUrl'>,
): Promise<OrchestratorProbe> {
  const orchestratorUrl = orchestratorUrlFrom(settings);
  if (!orchestratorUrl) return { state: 'invalid-url', url: null };

  try {
    await tokenlessClient(orchestratorUrl).health(PROBE_TIMEOUT_MS);
    return { state: 'online', url: orchestratorUrl };
  } catch {
    return { state: 'offline', url: orchestratorUrl };
  }
}

/** Asks whether the Orchestrator works for this Logseq window, or moves it here. Null for an older one, which answers all. */
export async function askForOrchestratorWindow(
  settings: Pick<PluginSettings, 'orchestratorUrl' | 'orchestratorToken'>,
  windowId: string,
  body: WindowRequest,
): Promise<WindowReply | null> {
  const orchestratorUrl = orchestratorUrlFrom(settings);
  const token = (settings.orchestratorToken ?? '').trim();
  if (!orchestratorUrl || token === '') throw new OrchestratorError(0, 'Set up the Orchestrator first.');

  const window = { id: windowId, ready: () => Promise.resolve(), lost: () => undefined };
  const transport = new OrchestratorTransport({ baseUrl: orchestratorUrl, token, proxy: logseqProxy(), window });
  // Through Logseq, like the health check: a blocked direct request would look like an Orchestrator that is off.
  transport.mode = 'proxy';

  try {
    const timeoutMs = ORCHESTRATOR_SERVICE_LIMIT.requestTimeoutMs;
    return await transport.request<WindowReply>({ method: 'POST', path: WINDOW_PATH, body, timeoutMs });
  } catch (error) {
    if (error instanceof OrchestratorError && error.status === HTTP_STATUS.notFound) return null;

    throw error;
  }
}

/** Creates the local-only orchestrator client through Logseq's network adapter when configured. */
export function createLogseqOrchestratorClient(
  settings: Pick<PluginSettings, 'orchestratorUrl' | 'orchestratorToken'>,
  options: Pick<OrchestratorClientOptions, 'prepareSend' | 'prepareSave' | 'window'> = {},
): OrchestratorClient | null {
  const orchestratorUrl = orchestratorUrlFrom(settings);
  const token = (settings.orchestratorToken ?? '').trim();
  if (!orchestratorUrl || token === '') return null;

  return new OrchestratorClient({
    baseUrl: orchestratorUrl,
    token,
    requestPolicy: () => {
      let limits;

      try {
        limits = readWorkLimits(logseq.settings ?? {});
      } catch {
        limits = WORK_DEFAULTS;
      }

      return { timeoutMs: limits.orchestratorWaitSeconds * MS_PER_SECOND, retries: limits.retryAttempts };
    },
    onRetry: (message) => {
      recordWarning(message, { source: 'orchestrator-read' });
      void logseq.UI.showMsg(message, 'warning');
    },
    proxy: logseqProxy(),
    prepareSave: options.prepareSave,
    ...(options.prepareSend ? { prepareSend: options.prepareSend } : {}),
    ...(options.window ? { window: options.window } : {}),
  });
}
