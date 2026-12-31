import { HTTP_STATUS } from '../../../core/src/contracts/http-status.ts';
import { parseHelperReport, parseHelperSettings, parseWindowSettings } from '../../../core/src/contracts/helper-app.ts';
import type { HelperEvent } from '../../../core/src/contracts/helper-app.ts';
import { HELPER_SUPERVISION } from '../automation/helper-app/helper-app-constants.ts';
import type { HelperAppControl } from '../automation/helper-app/index.ts';
import type { HelperSupervisorControl } from '../automation/helper-app/helper-supervisor.ts';
import type { ClientScope } from '../security/token-authentication/index.ts';
import { badRequest, HttpError, notFound } from './http-error.ts';
import { readJsonBody } from './request-body.ts';
import { recordSettingChange } from './routes/route-context.ts';
import type { RouteContext } from './routes/route-context.ts';

/** The `:id` of `/v1/helper/:id`, and whose token may use it. */
const HELPER_ACTION_SCOPE: ReadonlyMap<string, ClientScope> = new Map<string, ClientScope>([
  ['events', 'helper'],
  ['state', 'helper'],
  ['window', 'helper'],
  ['toggle', 'plugin'],
  ['settings', 'plugin'],
  ['renew-token', 'plugin'],
]);
const AUDIT_TOOL = 'helper-app';

type HelperParts = { app: HelperAppControl; supervisor: HelperSupervisorControl };

function requireHelper({ dependencies, resourceId, scope }: RouteContext): HelperParts {
  const { helperApp, helperSupervisor } = dependencies;
  if (!helperApp || !helperSupervisor) throw notFound('The helper app is unavailable in this orchestrator process.');

  const allowed = HELPER_ACTION_SCOPE.get(resourceId);
  if (!allowed) throw notFound();
  if (allowed !== scope) throw new HttpError(HTTP_STATUS.forbidden, 'token scope does not allow this');

  return { app: helperApp, supervisor: helperSupervisor };
}

function sseEvent(event: HelperEvent): string {
  return `data: ${JSON.stringify(event)}\n\n`;
}

/**
 * `GET /v1/helper/events`, for the helper's token only: the helper keeps this stream open while it runs, which
 * is how the Orchestrator knows it is running. It carries toggle, quit and settings events, never chat content.
 */
async function streamHelperEvents(context: RouteContext, { app, supervisor }: HelperParts): Promise<void> {
  const { request, response, corsHeaders } = context;
  const settings = await app.settings();
  response.writeHead(HTTP_STATUS.ok, {
    ...corsHeaders,
    'Content-Type': 'text/event-stream; charset=utf-8',
    'Cache-Control': 'no-store',
    Connection: 'keep-alive',
  });
  response.write(sseEvent({ type: 'settings', settings }));
  const heartbeat = setInterval(() => response.write(': keep-alive\n\n'), HELPER_SUPERVISION.heartbeatMs);
  const disconnect = supervisor.connect({
    send: (event) => response.write(sseEvent(event)),
    close: () => response.end(),
  });
  request.once('close', () => {
    clearInterval(heartbeat);
    disconnect();
  });
}

async function saveHelperSettings(context: RouteContext, { app, supervisor }: HelperParts): Promise<void> {
  const body = await readJsonBody(context.request);
  const saved = await app.saveSettings(parseHelperSettings(body.settings));
  supervisor.applySettings(saved);
  recordSettingChange(context.dependencies, AUDIT_TOOL, `settings: start ${saved.autoStart ? 'on' : 'off'}`);
  context.reply({ settings: saved });
}

/** The app's window menu: always on top and idle opacity. The rest of the settings stays as saved. */
async function saveWindowSettings(context: RouteContext, { app, supervisor }: HelperParts): Promise<void> {
  const change = parseWindowSettings(await readJsonBody(context.request));
  const saved = await app.saveSettings({ ...(await app.settings()), ...change });
  supervisor.applySettings(saved);
  recordSettingChange(context.dependencies, AUDIT_TOOL, `window: on top ${saved.alwaysOnTop ? 'on' : 'off'}`);
  context.reply({ settings: saved });
}

async function receiveReport(context: RouteContext, { supervisor }: HelperParts): Promise<void> {
  const report = parseHelperReport(await readJsonBody(context.request));
  if (!report) throw badRequest('"shortcut" must be registered, failed or none');

  supervisor.report(report);
  context.reply({ ok: true });
}

async function renewToken(context: RouteContext, { app, supervisor }: HelperParts): Promise<void> {
  try {
    await app.renewToken();
  } catch (error) {
    throw new HttpError(HTTP_STATUS.conflict, error instanceof Error ? error.message : 'could not renew the token');
  }

  // The helper reconnects, reads the new token and is let in again; anything holding the old one is not.
  supervisor.disconnectAll();
  recordSettingChange(context.dependencies, AUDIT_TOOL, 'token renewed');
  context.reply({ ok: true });
}

/** `GET`/`POST /v1/helper/:id`: the running helper's controls. Which token may use each is fixed above. */
export async function answerHelperControl(context: RouteContext): Promise<void> {
  const parts = requireHelper(context);
  const action = `${context.request.method ?? 'GET'} ${context.resourceId}`;

  switch (action) {
    case 'GET events':
      return streamHelperEvents(context, parts);
    case 'POST state':
      return receiveReport(context, parts);
    case 'GET window':
      context.reply({ settings: await parts.app.settings() });
      return;
    case 'POST window':
      return saveWindowSettings(context, parts);
    case 'POST toggle':
      context.reply({ result: await parts.supervisor.toggle() });
      return;
    case 'POST settings':
      return saveHelperSettings(context, parts);
    case 'POST renew-token':
      return renewToken(context, parts);
    default:
      throw notFound();
  }
}
