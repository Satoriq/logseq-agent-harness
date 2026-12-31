import { readFile } from 'node:fs/promises';
import { isAbsolute } from 'node:path';
import { isRecord } from '../../../../core/src/shared/guards.ts';
import { writeFileAtomic } from '../../configuration/orchestrator-configuration/index.ts';
import type { GraphPlace } from '../../tools/graph-read-tools.ts';
import { MCP_CLIENTS, OLD_SERVER_NAME } from './types.ts';
import type { McpClientName } from './types.ts';

const MIN_TOKEN_CHARS = 32;

/** One app and one graph. Each has its own token, so one can be cut off alone. */
export type ClientConnection = {
  client: McpClientName;
  /** The name of the entry in the app's config. */
  server: string;
  /** Null for a connection from before each graph had its own. It gets no notes. */
  place: GraphPlace | null;
  token: string;
};

export function isMcpClient(value: unknown): value is McpClientName {
  return typeof value === 'string' && (MCP_CLIENTS as readonly string[]).includes(value);
}

export function isSameGraph(first: GraphPlace | null, second: GraphPlace | null): boolean {
  return first !== null && second !== null && first.graph === second.graph && first.root === second.root;
}

function isToken(value: unknown): value is string {
  return typeof value === 'string' && value.length >= MIN_TOKEN_CHARS;
}

function parsePlace({ graph, root }: Record<string, unknown>): GraphPlace | null {
  const isValidRoot = root === null || (typeof root === 'string' && isAbsolute(root));
  return typeof graph === 'string' && graph !== '' && isValidRoot ? { graph, root } : null;
}

function parseConnection(value: unknown): ClientConnection[] {
  if (!isRecord(value) || !isMcpClient(value.client) || !isToken(value.token)) return [];

  const { client, server, token } = value;
  return typeof server === 'string' && server !== '' ? [{ client, server, token, place: parsePlace(value) }] : [];
}

/** Older Orchestrators kept one token for each app: `{ "codex": "…" }`. */
function parseOldConnections(saved: Record<string, unknown>): ClientConnection[] {
  return Object.entries(saved).flatMap(([client, token]) =>
    isMcpClient(client) && isToken(token) ? [{ client, server: OLD_SERVER_NAME, place: null, token }] : [],
  );
}

/** A missing or damaged file means no app is connected. */
export async function readConnections(file: string): Promise<ClientConnection[]> {
  try {
    const saved: unknown = JSON.parse(await readFile(file, 'utf8'));
    if (!isRecord(saved)) return [];

    const connections: unknown[] = Array.isArray(saved.connections) ? saved.connections : [];
    return [...connections.flatMap(parseConnection), ...parseOldConnections(saved)];
  } catch {
    return [];
  }
}

export async function writeConnections(file: string, connections: readonly ClientConnection[]): Promise<void> {
  const saved = connections.map(({ client, server, place, token }) => ({
    ...{ client, server, graph: place?.graph ?? null, root: place?.root ?? null, token },
  }));
  await writeFileAtomic(file, `${JSON.stringify({ connections: saved }, null, 2)}\n`);
}
