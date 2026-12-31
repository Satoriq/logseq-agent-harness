import type { IncomingMessage } from 'node:http';
import { HTTP_STATUS } from '../../../core/src/contracts/http-status.ts';
import type { HelperOverview, HelperRunState } from '../../../core/src/contracts/helper-app.ts';
import type { HelperAppControl } from '../automation/helper-app/index.ts';
import type { HelperSupervisorControl } from '../automation/helper-app/helper-supervisor.ts';
import type { AuditLog } from '../observability/audit-log/index.ts';
import { badRequest, HttpError, notFound } from './http-error.ts';
import { readJsonBody } from './request-body.ts';

export type { HelperOverview };
export type HelperAppReply = { status: number; body: { helper: HelperOverview } };

export type HelperAppRequest = {
  method: string;
  request: IncomingMessage;
  /** Absent when this Orchestrator process may not manage the helper (not the configured Orchestrator). */
  helper: HelperAppControl | undefined;
  /** Absent in tests that build only the installer. */
  supervisor?: HelperSupervisorControl;
  audit: AuditLog | undefined;
};

const HELPER_ACTIONS = ['install', 'remove'] as const;
type HelperAction = (typeof HELPER_ACTIONS)[number];
const AUDIT_TOOL = 'helper-app';

function auditHelper(audit: AuditLog | undefined, outcome: string): void {
  void audit?.record({ kind: 'settings', chatId: 'orchestrator', tool: AUDIT_TOOL, outcome });
}

const STOPPED: HelperRunState = { running: false, report: null };

export async function helperOverview(
  helper: HelperAppControl,
  supervisor: HelperSupervisorControl | undefined,
): Promise<HelperOverview> {
  const [status, settings] = await Promise.all([helper.status(), helper.settings()]);
  return { ...status, run: supervisor?.state() ?? STOPPED, settings };
}

type HelperParts = Pick<HelperAppRequest, 'supervisor' | 'audit'> & { helper: HelperAppControl };

/**
 * Starts the download and build, and answers at once: it takes minutes. The panel follows `progress`. A
 * running helper quits first (Windows locks its files) and starts again from the new app afterwards.
 */
async function startInstall({ helper, supervisor, audit }: HelperParts): Promise<HelperAppReply> {
  const before = await helper.status();
  if (!before.supported) throw new HttpError(HTTP_STATUS.conflict, 'the helper app is not available on this system');

  auditHelper(audit, `install ${before.pinnedVersion} started`);
  supervisor?.quit();
  void helper.install().then(
    (done) => {
      auditHelper(audit, `installed ${done.version ?? before.pinnedVersion}`);
      supervisor?.start();
    },
    () => auditHelper(audit, 'install failed'),
  );
  return { status: HTTP_STATUS.accepted, body: { helper: await helperOverview(helper, supervisor) } };
}

async function removeHelper({ helper, supervisor, audit }: HelperParts): Promise<HelperAppReply> {
  try {
    supervisor?.quit();
    await helper.remove();
    auditHelper(audit, 'removed');
    return { status: HTTP_STATUS.ok, body: { helper: await helperOverview(helper, supervisor) } };
  } catch (error) {
    throw new HttpError(
      HTTP_STATUS.conflict,
      error instanceof Error ? error.message : 'could not remove the helper app',
    );
  }
}

/**
 * `GET /v1/helper`: whether the helper app is installed, its version, whether an update is pinned, the Linux
 * sandbox state and install progress. `POST` with `{ "action": "install" | "remove", "confirm": true }`:
 * download, check and build it, or remove it. The request names no URL, path or version: the Orchestrator downloads
 * only the pinned release. The caller has already required the plugin token, so models and connected apps
 * can't reach it, and `confirm` is sent only by the visible panel button or the CLI after the user said yes.
 */
export async function helperAppReply({ method, request, helper, ...rest }: HelperAppRequest): Promise<HelperAppReply> {
  if (!helper) throw notFound('The helper app is unavailable in this orchestrator process.');

  if (method === 'GET') {
    return { status: HTTP_STATUS.ok, body: { helper: await helperOverview(helper, rest.supervisor) } };
  }

  const body = await readJsonBody(request);
  const action = HELPER_ACTIONS.find((name): name is HelperAction => name === body.action);
  if (!action) throw badRequest(`"action" must be one of: ${HELPER_ACTIONS.join(', ')}`);
  if (body.confirm !== true) throw badRequest(`"${action}" downloads or deletes an app and requires "confirm": true`);

  const parts = { helper, ...rest };
  return action === 'install' ? startInstall(parts) : removeHelper(parts);
}
