import type { PageRefs } from '../../../../core/src/contracts/panel-state.ts';
import { readRecord } from '../../../../core/src/shared/field-readers.ts';
import { MAX_GRAPH_NAME_CHARS } from '../../../../core/src/shared/text-limits.ts';
import type { ServerDeps } from '../orchestrator-http-server/types.ts';
import { badRequest } from '../http-error.ts';
import { isUuid, optionalString, readJsonBody } from '../request-body.ts';
import type { RouteContext } from './route-context.ts';

const MAX_AGE_MS = 30_000;
const MAX_SIDEBAR = 100;
type Snapshot = { graph: string; expires: number; refs: PageRefs };
const snapshots = new WeakMap<ServerDeps, Snapshot>();

function readSidebarPage(page: unknown): PageRefs['sidebar'][number] {
  const { uuid, collapsed } = readRecord(page);

  if (typeof uuid !== 'string' || !isUuid(uuid) || typeof collapsed !== 'boolean') {
    throw badRequest('Invalid sidebar reference');
  }

  return { uuid, collapsed };
}

/** Only the plugin can publish. Never store titles, text or a persistent page history. */
export async function publishPages({ request, dependencies, reply }: RouteContext): Promise<void> {
  const body = await readJsonBody(request);
  const graph = optionalString(body, 'graph', MAX_GRAPH_NAME_CHARS);
  const { main, sidebar } = body;

  if (
    !graph ||
    (main !== null && (typeof main !== 'string' || !isUuid(main))) ||
    !Array.isArray(sidebar) ||
    sidebar.length > MAX_SIDEBAR
  ) {
    throw badRequest('Invalid page references');
  }

  const refs: PageRefs = {
    main,
    sidebar: sidebar.map(readSidebarPage),
  };

  if (dependencies.graphName?.() === graph) {
    snapshots.set(dependencies, { graph, refs, expires: Date.now() + MAX_AGE_MS });
  }

  reply({ ok: true });
}

export function readPages({ dependencies, reply }: RouteContext): void {
  const snapshot = snapshots.get(dependencies);

  if (snapshot && snapshot.expires > Date.now() && dependencies.graphName?.() === snapshot.graph) {
    reply(snapshot.refs);
    return;
  }

  snapshots.delete(dependencies);
  reply({ main: null, sidebar: [] });
}
