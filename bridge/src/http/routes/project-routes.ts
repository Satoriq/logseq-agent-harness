import type { ProjectAppSettings, ProjectAppState } from '../../../../core/src/contracts/project-access.ts';
import { HTTP_STATUS } from '../../../../core/src/contracts/http-status.ts';
import { connectCommand } from '../../projects/connect-command.ts';
import type { ProjectConnections } from '../../projects/project-connections.ts';
import { badRequest, HttpError, notFound } from '../http-error.ts';
import { readJsonBody } from '../request-body.ts';
import { recordSettingChange, requireUuid } from './route-context.ts';
import type { RouteContext, Routes } from './route-context.ts';

const NO_PROJECT = 'This project is not in the graph that the Bridge has open. Open its graph in Logseq and try again.';
const SETTING_NAMES = ['isLimited', 'readsChats'] as const satisfies readonly (keyof ProjectAppSettings)[];

/** What connected apps may do with one project. Only the panel's own token reaches these. */
export const PROJECT_ROUTES: Routes = {
  'GET project-access/:id': async (context) => {
    const uuid = requireUuid(context, NO_PROJECT);
    context.reply(await describe(requireConnections(context), uuid));
  },
  'POST project-access/:id': changeAccess,
};

function requireConnections({ dependencies }: RouteContext): ProjectConnections {
  if (!dependencies.projectConnections) throw notFound();

  return dependencies.projectConnections;
}

async function describe(connections: ProjectConnections, uuid: string): Promise<ProjectAppState> {
  return { ...(await connections.settings(uuid)), command: connectCommand(uuid) };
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

function readSettings(body: Record<string, unknown>): Partial<ProjectAppSettings> {
  const settings: Partial<ProjectAppSettings> = {};

  for (const name of SETTING_NAMES) {
    const value = body[name];
    if (value === undefined) continue;
    if (typeof value !== 'boolean') throw badRequest(`"${name}" must be true or false`);

    settings[name] = value;
  }

  return settings;
}

async function changeAccess(context: RouteContext): Promise<void> {
  const uuid = requireUuid(context, NO_PROJECT);
  const connections = requireConnections(context);
  const body = await readJsonBody(context.request);
  const { action } = body;

  if (action === 'connect') await connections.connect(uuid, await requireProjectGraph(context, uuid));
  else if (action === 'disconnect') await connections.disconnect(uuid, context.dependencies.graphName?.() ?? '');
  else if (action === 'remove') {
    await connections.remove(uuid);
    await context.dependencies.investigator?.forgetProject(uuid);
  } else if (action === 'save') {
    await connections.save(uuid, await requireProjectGraph(context, uuid), readSettings(body));
  } else throw badRequest('"action" must be connect, disconnect, remove or save');

  recordSettingChange(context.dependencies, 'projectAccess', action);
  context.reply(await describe(connections, uuid));
}
