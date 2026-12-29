import { isProjectApp, isSavedChatScope, SAVED_CHAT_SCOPES } from '../../../../core/src/contracts/project-access.ts';
import type { ProjectApp, ProjectAppSettings, ProjectAppState } from '../../../../core/src/contracts/project-access.ts';
import { HTTP_STATUS } from '../../../../core/src/contracts/http-status.ts';
import { PROJECT_ERROR } from '../../../../core/src/projects/project-constants.ts';
import { connectCommand } from '../../projects/connect-command.ts';
import type { ProjectConnections } from '../../projects/project-connections.ts';
import { badRequest, HttpError, notFound } from '../http-error.ts';
import { readJsonBody } from '../request-body.ts';
import { recordSettingChange, requireUuid } from './route-context.ts';
import type { RouteContext, Routes } from './route-context.ts';

const NO_PROJECT = PROJECT_ERROR.notOpen;

/** What connected apps may do with one project. Only the panel's own token reaches these. */
export const PROJECT_ROUTES: Routes = {
  'GET project-access/:id': async (context) => {
    const uuid = requireUuid(context, NO_PROJECT);
    context.reply(await describe(context, uuid));
  },
  'POST project-access/:id': changeAccess,
};

function requireConnections({ dependencies }: RouteContext): ProjectConnections {
  if (!dependencies.projectConnections) throw notFound();

  return dependencies.projectConnections;
}

async function describe(context: RouteContext, uuid: string): Promise<ProjectAppState> {
  const { isLimited, savedChats, connected } = await requireConnections(context).settings(uuid);
  // Codex often comes with another app and is then not on the PATH, so its own path is named.
  const codex = (await context.dependencies.codex?.status().catch(() => null))?.path ?? undefined;
  return {
    ...{ isLimited, savedChats },
    apps: {
      'claude-code': { isConnected: connected['claude-code'], command: connectCommand('claude-code', uuid) },
      codex: { isConnected: connected.codex, command: connectCommand('codex', uuid, { codex }) },
    },
  };
}

/** Only a page that "AI Projects" lists in the open graph can be connected. */
async function requireProjectGraph({ dependencies }: RouteContext, uuid: string): Promise<string> {
  const projects = await dependencies.projects?.list().catch(() => null);
  const graph = dependencies.graphName?.() ?? null;

  if (graph === null || !projects?.some((project) => project.uuid.toLowerCase() === uuid)) {
    throw new HttpError(HTTP_STATUS.conflict, NO_PROJECT);
  }

  return graph;
}

function readSettings({ isLimited, savedChats }: Record<string, unknown>): Partial<ProjectAppSettings> {
  if (isLimited !== undefined && typeof isLimited !== 'boolean') throw badRequest('"isLimited" must be true or false');

  if (savedChats !== undefined && !isSavedChatScope(savedChats)) {
    throw badRequest(`"savedChats" must be one of: ${SAVED_CHAT_SCOPES.join(', ')}`);
  }

  return { ...(isLimited === undefined ? {} : { isLimited }), ...(savedChats === undefined ? {} : { savedChats }) };
}

function readApp({ app }: Record<string, unknown>): ProjectApp {
  if (!isProjectApp(app)) throw badRequest('"app" must be claude-code or codex');

  return app;
}

async function changeAccess(context: RouteContext): Promise<void> {
  const uuid = requireUuid(context, NO_PROJECT);
  const connections = requireConnections(context);
  const body = await readJsonBody(context.request);
  const { action } = body;

  if (action === 'connect') {
    await connections.connect(uuid, readApp(body), await requireProjectGraph(context, uuid));
  } else if (action === 'disconnect') await connections.disconnect(uuid, readApp(body));
  else if (action === 'remove') {
    await connections.remove(uuid);
    await context.dependencies.investigator?.forgetProject(uuid);
  } else if (action === 'save') {
    await connections.save(uuid, await requireProjectGraph(context, uuid), readSettings(body));
  } else throw badRequest('"action" must be connect, disconnect, remove or save');

  recordSettingChange(context.dependencies, 'projectAccess', action);
  context.reply(await describe(context, uuid));
}
