import { isRecord } from '../../../../core/src/shared/guards.ts';
import { ConnectedAppError } from './connected-app-error.ts';
import type { ConfiguredClientName, ServerEntry } from './types.ts';

/** Our entries in an app's own config file: writing them, taking them out, and reading what they start. */

/** The word after the script that makes the Orchestrator's program an app's MCP server. */
export const ADAPTER_COMMAND = 'mcp';
/** The lines we write in Codex's table. A line the user wrote in another form does not match. */
const CODEX_COMMAND = /^command = (".*")$/mu;
const CODEX_ARGUMENTS = /^args = (\[.*\])$/mu;

type ConfigText = { text: string | null; file: string };
/** The entry to write under a name; null takes it out. */
export type EntryChanges = ReadonlyMap<string, ServerEntry | null>;
/** What the entry starts. A part is missing where the user wrote it in a form we do not read. */
export type StartedProgram = { command?: string; script?: string; isOurs: boolean };

const codexTable = (server: string): string => `[mcp_servers.${server}]`;

function withClaudeEntries({ text, file }: ConfigText, changes: EntryChanges): string {
  let config: Record<string, unknown>;

  try {
    // An app that was just installed can leave an empty file.
    config = JSON.parse(text?.trim() ? text : '{}') as Record<string, unknown>;
  } catch {
    throw new ConnectedAppError(`${file} isn't valid JSON, so it was left alone. Fix it and try again.`);
  }

  const servers = { ...((config.mcpServers ?? {}) as Record<string, unknown>) };

  for (const [server, entry] of changes) {
    if (entry) servers[server] = entry;
    else delete servers[server];
  }

  if (Object.keys(servers).length > 0) config.mcpServers = servers;
  else delete config.mcpServers;

  return `${JSON.stringify(config, null, 2)}\n`;
}

/** Removes our tables. Tables end at the next header; the args we write stay on one line. */
function dropCodexTables(text: string, servers: Iterable<string>): string {
  const dropped = new Set([...servers].map(codexTable));
  let skip = false;
  const kept = text.split('\n').filter((line) => {
    if (line.trimStart().startsWith('[')) skip = dropped.has(line.trim());

    return !skip;
  });
  return kept.join('\n').trimEnd();
}

/** A JSON string is also a valid TOML basic string. All on one line each, so dropCodexTables finds the end. */
function codexEntry(server: string, entry: ServerEntry): string {
  const environment = Object.entries(entry.env ?? {}).map(([name, value]) => `${name} = ${JSON.stringify(value)}`);
  return [
    codexTable(server),
    `command = ${JSON.stringify(entry.command)}`,
    `args = [${entry.args.map((argument) => JSON.stringify(argument)).join(', ')}]`,
    ...(environment.length > 0 ? [`env = { ${environment.join(', ')} }`] : []),
  ].join('\n');
}

function withCodexEntries({ text }: ConfigText, changes: EntryChanges): string {
  const kept = dropCodexTables(text ?? '', changes.keys());
  const added = [...changes].flatMap(([server, entry]) => (entry ? [codexEntry(server, entry)] : []));
  const parts = [...(kept === '' ? [] : [kept]), ...added];
  return parts.length === 0 ? '' : `${parts.join('\n\n')}\n`;
}

/** The names can be anyone's, so an entry that starts another program is never replaced. */
function requireOwnEntries(client: ConfiguredClientName, { text, file }: ConfigText, changes: EntryChanges): void {
  for (const [server, entry] of changes) {
    if (entry === null || findEntry(client, server, text ?? '')?.isOurs !== false) continue;

    throw new ConnectedAppError(`${file} already has another server named "${server}". Rename it and try again.`);
  }
}

export function withEntries(client: ConfiguredClientName, config: ConfigText, changes: EntryChanges): string {
  requireOwnEntries(client, config, changes);
  return client === 'claude-desktop' ? withClaudeEntries(config, changes) : withCodexEntries(config, changes);
}

function startedProgram(command: unknown, args: unknown): StartedProgram {
  const [script, mode] = Array.isArray(args) ? (args as unknown[]) : [];
  return {
    isOurs: mode === ADAPTER_COMMAND,
    ...(typeof command === 'string' ? { command } : {}),
    ...(typeof script === 'string' ? { script } : {}),
  };
}

function parseJson(text: string | undefined): unknown {
  try {
    return text === undefined ? undefined : (JSON.parse(text) as unknown);
  } catch {
    return undefined;
  }
}

function claudeProgram(server: string, text: string): StartedProgram | null {
  const config = parseJson(text);
  const servers = isRecord(config) ? config.mcpServers : undefined;
  const entry = isRecord(servers) ? servers[server] : undefined;
  return isRecord(entry) ? startedProgram(entry.command, entry.args) : null;
}

function codexProgram(server: string, text: string): StartedProgram | null {
  const lines = text.split('\n');
  const start = lines.findIndex((line) => line.trim() === codexTable(server));
  if (start === -1) return null;

  const rest = lines.slice(start + 1);
  const end = rest.findIndex((line) => line.trimStart().startsWith('['));
  const table = (end === -1 ? rest : rest.slice(0, end)).join('\n');
  return startedProgram(parseJson(CODEX_COMMAND.exec(table)?.[1]), parseJson(CODEX_ARGUMENTS.exec(table)?.[1]));
}

/** Null when the file has no entry with this name. */
export function findEntry(client: ConfiguredClientName, server: string, text: string): StartedProgram | null {
  return client === 'claude-desktop' ? claudeProgram(server, text) : codexProgram(server, text);
}
