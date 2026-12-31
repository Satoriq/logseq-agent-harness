import { publishPages, readPages } from './page-context.ts';
import { graphRootFrom } from '../../graph/graph-root.ts';
import { safeException } from '../../observability/orchestrator-logger/graph-exception.ts';
import { HTTP_STATUS } from '../../../../core/src/contracts/http-status.ts';
import { MAX_GRAPH_NAME_CHARS } from '../../../../core/src/shared/text-limits.ts';
import type { Job } from '../../../../core/src/contracts/inbox-jobs.ts';
import type { Worker } from '../../automation/graph-request-worker/index.ts';
import { log } from '../../observability/orchestrator-logger/index.ts';
import type { ServerDeps } from '../orchestrator-http-server/types.ts';
import { parseFoundNotes } from '../chat-request-parsers.ts';
import { isUuid, optionalString, readJsonBody } from '../request-body.ts';
import { badRequest, HttpError, notFound } from '../http-error.ts';
import { requireUuid } from './route-context.ts';
import { MAX_GRAPH_PATH_CHARS, rememberWindowGraph } from './window-routes.ts';
import type { RouteContext, Routes } from './route-context.ts';

const MAX_GRAPH_EVENTS = 200;
const LIST_FAILED = {
  skills: 'Could not read your skills. Check that this graph is open in Logseq.',
  projects: 'Could not read your projects. Check that this graph is open in Logseq.',
} as const;

/** What the plugin reports about the open graph, and the @ai requests found in it. */
export const GRAPH_ROUTES: Routes = {
  'GET page-context': readPages,
  'POST page-context': publishPages,
  'POST active-graph': receiveActiveGraph,
  'POST graph-events': receiveGraphEvents,
  'GET skills': async ({ dependencies, reply }) => {
    if (!dependencies.skills) throw notFound();

    reply({ skills: await ownList(dependencies.skills, 'skills') });
  },
  'GET projects': async ({ dependencies, reply }) => {
    if (!dependencies.projects) throw notFound();

    reply({ projects: await ownList(dependencies.projects, 'projects') });
  },
  'GET inbox': async (context) => {
    context.reply({ jobs: await inboxOf(context) });
  },
  'POST inbox/:id': decideInboxJob,
};

/** A list from one of the user's own pages, for a menu. */
async function ownList<Item>(
  source: { list: () => Promise<Item[] | null> },
  name: keyof typeof LIST_FAILED,
): Promise<Item[] | null> {
  try {
    return await source.list();
  } catch (error) {
    log.warn(`Could not list the ${name}`, safeException(error));
    throw new HttpError(HTTP_STATUS.conflict, LIST_FAILED[name]);
  }
}

function requireWorker({ dependencies }: RouteContext): Worker {
  if (!dependencies.worker) throw notFound();

  return dependencies.worker;
}

/** The @ai requests, then the cards of jobs that wait. */
async function inboxOf(context: RouteContext): Promise<Job[]> {
  const requests = await requireWorker(context).inbox();
  const { jobs, taskJobs } = context.dependencies;
  return [...requests, ...(jobs?.inbox() ?? []), ...(taskJobs?.inbox() ?? [])];
}

async function receiveGraphEvents(context: RouteContext): Promise<void> {
  const worker = requireWorker(context);
  const body = await readJsonBody(context.request);
  const blockUuids = blockIds(body.uuids ?? [], 'uuids');
  const aiUuids = blockIds(body.aiUuids ?? blockUuids, 'aiUuids');
  const edits = blockIds(body.aiEdits ?? [], 'aiEdits');
  if (edits.length) await worker.checkEdits(edits);

  const taskUuids = blockIds(body.taskUuids ?? [], 'taskUuids');
  // What the panel's note index found for each @ai note (ids only; the Orchestrator re-reads them).
  const found = parseFoundNotes(body.found, aiUuids);
  // A request can take a while, and whoever reported it doesn't wait for the answer.
  void worker.changed(aiUuids, found);
  void context.dependencies.jobs?.notesChanged(blockUuids);
  void context.dependencies.taskJobs?.tasksChanged(taskUuids);

  if (body.scan === true) {
    void worker.scan().catch((error) => log.warn('could not scan for @ai requests', safeException(error)));
  }

  context.reply({ ok: true }, HTTP_STATUS.accepted);
}

function blockIds(value: unknown, key: string): string[] {
  const isValid =
    Array.isArray(value) &&
    value.length <= MAX_GRAPH_EVENTS &&
    value.every((blockUuid) => typeof blockUuid === 'string' && isUuid(blockUuid));
  if (!isValid) throw badRequest(`"${key}" must be a list of at most ${MAX_GRAPH_EVENTS} block ids`);

  return value as string[];
}

/**
 * The plugin names the open graph and says which folder it is in. The folder tells two graphs of the same name apart,
 * and its assets are where images in notes are read from. It stays in memory.
 */
async function receiveActiveGraph({ request, url, dependencies, reply }: RouteContext): Promise<void> {
  const body = await readJsonBody(request);
  const graph = optionalString(body, 'graph', MAX_GRAPH_NAME_CHARS);
  const folder = optionalString(body, 'path', MAX_GRAPH_PATH_CHARS);

  // An unusable path is left out: the graph is then found by name, without its images.
  const root = folder ? await graphRootFrom(folder).catch(() => undefined) : undefined;

  if (!graph || !(await isOpenGraph(dependencies, graph, root))) {
    throw new HttpError(
      HTTP_STATUS.conflict,
      'Open the selected database in Logseq and check CLI access before retrying.',
    );
  }

  await rememberWindowGraph(dependencies, url, { graph, root: dependencies.graphRoot?.() ?? null });

  // Without its images a graph still works. The log gets no local path.
  if (folder && root !== undefined) {
    const isStillOpen = (): boolean => dependencies.graphName?.() === graph && dependencies.graphRoot?.() === root;
    await dependencies.graphAssets
      ?.setGraph(graph, folder, isStillOpen)
      .catch((error: unknown) => log.warn('Graph assets path rejected', safeException(error)));
  }

  reply({ ok: true });
}

async function isOpenGraph(
  { followGraph, followActiveGraph, graphName }: ServerDeps,
  graph: string,
  root: string | null | undefined,
): Promise<boolean> {
  try {
    await (followActiveGraph ?? followGraph)?.(graph, root);
    const matches = graphName?.() === graph;
    if (!matches) log.warn('Graph selection · active graph mismatch');

    return matches;
  } catch (error) {
    log.warn('Graph selection failed', safeException(error));
    return false;
  }
}

async function decideInboxJob(context: RouteContext): Promise<void> {
  const worker = requireWorker(context);
  const jobId = requireUuid(context, 'that request is no longer in the Inbox');
  const { decision } = await readJsonBody(context.request);

  if (decision !== 'apply' && decision !== 'reject' && decision !== 'run') {
    throw badRequest('"decision" must be "apply", "reject" or "run"');
  }

  await worker.decide(jobId, decision);
  context.reply({ jobs: await inboxOf(context) });
}
