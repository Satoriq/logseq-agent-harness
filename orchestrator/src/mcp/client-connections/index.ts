import { copyFile, mkdir, readFile } from 'node:fs/promises';
import { dirname } from 'node:path';
import { newToken } from '../../security/token-authentication/index.ts';
import { writeFileAtomic } from '../../configuration/orchestrator-configuration/index.ts';
import { clientConfigFiles } from './client-config-files.ts';
import { ADAPTER_COMMAND, withEntries } from './config-entries.ts';
import type { EntryChanges } from './config-entries.ts';
import { isSameGraph, readConnections, writeConnections } from './connection-store.ts';
import type { ClientConnection } from './connection-store.ts';
import { serverNameFor } from './server-name.ts';
import { CHATGPT_CLIENT, OLD_SERVER_NAME } from './types.ts';
import type { ClientPlace } from './client-config-files.ts';
import type {
  AdapterProgram,
  ConfiguredClientName,
  ConnectClientOptions,
  DisconnectClientOptions,
  McpClientName,
  RepairClientOptions,
  ServerEntry,
} from './types.ts';

export { clientConfigPath } from './client-config-files.ts';
export { isMcpClient, readConnections } from './connection-store.ts';
export type { ClientConnection } from './connection-store.ts';
export { CHATGPT_CLIENT, MCP_CLIENTS, OLD_SERVER_NAME } from './types.ts';
export type { McpClientName } from './types.ts';

/**
 * Apps that start the orchestrator's tools as a local MCP program. Each graph is a server of its own in the app, named
 * after it ("logseq-Demo"), with its own token. So the audit log tells the apps apart, one can be cut off alone,
 * and a request for one graph never reaches another. The apps always count as cloud: the
 * orchestrator can't see what such an app does with a result. Their writes go through the same
 * checks as any other, and wait on cards in the Logseq panel (see mcp-endpoint.ts).
 *
 * connect and disconnect change that app's own config file (keeping a backup), and only our
 * entries in it. ChatGPT has no config file here, so it only gets a token.
 */

/** One chat for all connected apps. It holds their cards, not a conversation, so it isn't listed. */
export { APPS_CHAT_ID } from '../../../../core/src/contracts/fixed-chats.ts';

/** Names the connection for the adapter. An entry without it is from before each graph had its own. */
export const SERVER_FLAG = '--server';

/** Not in MCP_CLIENTS: each connection belongs to a project (project-connections.ts) and is made with a command. */
export const CLAUDE_CODE_CLIENT = 'claude-code';

const CLIENT_LABELS: ReadonlyMap<string, string> = new Map([
  ['claude-desktop', 'Claude Desktop'],
  ['codex', 'Codex'],
  [CHATGPT_CLIENT, 'ChatGPT'],
  [CLAUDE_CODE_CLIENT, 'Claude Code'],
]);

export function clientLabel(client: string): string {
  return CLIENT_LABELS.get(client) ?? client;
}

async function readIfExists(file: string): Promise<string | null> {
  try {
    return await readFile(file, 'utf8');
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return null;

    throw error;
  }
}

type ConfigEdit = { file: string; before: string | null; after: string };

async function planEdit(client: ConfiguredClientName, file: string, changes: EntryChanges): Promise<ConfigEdit | null> {
  const before = await readIfExists(file);
  const isOnlyRemoving = [...changes.values()].every((entry) => entry === null);
  if (before === null && isOnlyRemoving) return null;

  const after = withEntries(client, { text: before, file }, changes);
  return after === before ? null : { file, before, after };
}

async function saveEdit({ file, before, after }: ConfigEdit): Promise<void> {
  await mkdir(dirname(file), { recursive: true });
  if (before !== null) await copyFile(file, `${file}.logseq-ai.bak`);

  await writeFileAtomic(file, after);
}

/** Works out every edit before the first is saved, so a damaged file leaves all of them alone. */
async function editAppConfig(client: McpClientName, place: ClientPlace, changes: EntryChanges): Promise<string[]> {
  if (client === CHATGPT_CLIENT || changes.size === 0) return [];

  const files = await clientConfigFiles(client, place);
  const edits = await Promise.all(files.map((file) => planEdit(client, file, changes)));

  for (const edit of edits) {
    if (edit) await saveEdit(edit);
  }

  return files;
}

/** What an app starts after the program: `<script> mcp <client> --server <name>`. */
export function adapterArguments(script: string, client: McpClientName, server: string): string[] {
  return [script, ADAPTER_COMMAND, client, SERVER_FLAG, server];
}

/** The entries of all graphs of the app, so one that an update broke is repaired along. */
function entriesFor(connections: readonly ClientConnection[], options: AdapterProgram): EntryChanges {
  const environment = options.runtimeEnvironment ?? {};
  const entries = connections.map(({ client, server }): [string, ServerEntry] => [
    server,
    {
      command: options.node,
      args: adapterArguments(options.script, client, server),
      ...(Object.keys(environment).length > 0 ? { env: environment } : {}),
    },
  ]);
  return new Map<string, ServerEntry | null>([[OLD_SERVER_NAME, null], ...entries]);
}

/** ChatGPT has one tunnel, so it has one graph. The other apps keep the connections of other graphs. */
function keptConnections(client: McpClientName, saved: readonly ClientConnection[]): ClientConnection[] {
  return client === CHATGPT_CLIENT ? [] : connectionsOf(client, saved).filter(({ place }) => place !== null);
}

export function connectionsOf(client: McpClientName, saved: readonly ClientConnection[]): ClientConnection[] {
  return saved.filter((connection) => connection.client === client);
}

/**
 * Gives the app a token for this graph and an entry of its own for it. A connection from before each graph had
 * one goes away. Returns the changed files and the entry's name.
 */
export async function connectClient(
  client: McpClientName,
  options: ConnectClientOptions,
): Promise<{ files: string[]; server: string }> {
  const { tokensFile, graph } = options;
  const saved = await readConnections(tokensFile);
  const server = serverNameFor(graph, saved);
  const known = connectionsOf(client, saved).find(({ place }) => isSameGraph(place, graph));
  const connection = known ?? { client, server, place: graph, token: newToken() };
  const others = keptConnections(client, saved).filter((kept) => kept !== known);
  const connections = [...others, connection];
  const files = await editAppConfig(client, options, entriesFor(connections, options));
  await writeConnections(tokensFile, [...saved.filter((other) => other.client !== client), ...connections]);
  return { files, server };
}

/** Writes the app's entries again, with the program as it is now. The graphs and tokens stay. */
export async function repairClient(client: McpClientName, options: RepairClientOptions): Promise<void> {
  const connections = keptConnections(client, await readConnections(options.tokensFile));
  await editAppConfig(client, options, entriesFor(connections, options));
}

/**
 * Ends one connection of the app, or all of them. Revokes the tokens first, so the app is cut off even if its
 * config can't be changed. Returns the files without the entries.
 */
export async function disconnectClient(client: McpClientName, options: DisconnectClientOptions): Promise<string[]> {
  const { tokensFile, server } = options;
  const saved = await readConnections(tokensFile);
  const ended = connectionsOf(client, saved).filter(
    (connection) => (server ?? connection.server) === connection.server,
  );
  await writeConnections(
    tokensFile,
    saved.filter((connection) => !ended.includes(connection)),
  );
  const removed = [...ended.map((connection) => connection.server), ...(server === undefined ? [OLD_SERVER_NAME] : [])];
  return editAppConfig(client, options, new Map(removed.map((name) => [name, null])));
}
