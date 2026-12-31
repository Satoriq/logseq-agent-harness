import { isDeepStrictEqual } from 'node:util';
import { PROPERTIES_QUERY } from '../../../../core/src/graph/graph-query.ts';
import { readRecord, readText } from '../../../../core/src/shared/field-readers.ts';
import { log } from '../../observability/orchestrator-logger/index.ts';
import { listedServers } from './diagnostics.ts';
import { GRAPH_SERVER_HOST, GraphServerTimeout, queryGraphServer } from './graph-server-client.ts';
import type { GraphQuery, GraphServerAddress } from './graph-server-client.ts';
import type { CliRequest, CliResult } from './types.ts';

const QUERY_COMMAND = 'query';
const MAX_PORT = 65_535;
/** A check costs a run of the command, so one that failed is not repeated at every read. */
const FAILED_CHECK_TTL_MS = 60_000;

type GraphServer = GraphServerAddress & { pid: number };
type Check = { isGood: Promise<boolean>; failedAt?: number };
/** Runs the same query with the `logseq` command. */
type RunCommand = (query: GraphQuery) => Promise<CliResult>;

function serverFrom(row: unknown): [string, GraphServer] | undefined {
  const { graph, repo, host, port, pid } = readRecord(row);
  const [graphName, repoName] = [readText(graph), readText(repo)];
  if (!graphName || !repoName || host !== GRAPH_SERVER_HOST) return undefined;
  if (typeof port !== 'number' || !Number.isInteger(port) || port < 1 || port > MAX_PORT) return undefined;

  return typeof pid === 'number' ? [graphName, { repo: repoName, port, pid }] : undefined;
}

function queryOf({ command, options = {} }: CliRequest): GraphQuery | undefined {
  const { query, inputs, ...others } = options;

  if (command.join(' ') !== QUERY_COMMAND || typeof query !== 'string' || Object.keys(others).length > 0) {
    return undefined;
  }

  return { query, inputs: inputs === undefined ? undefined : String(inputs) };
}

/**
 * Starting the `logseq` command takes over 130 ms, and all it does for a query is ask the graph's local server.
 * For the Orchestrator's own fixed queries this asks that server directly, over a connection that stays open. That is
 * an internal part of Logseq, so whenever something is unexpected the command does the read.
 */
export class GraphServerReads {
  #servers = new Map<string, GraphServer>();
  readonly #checks = new WeakMap<GraphServer, Check>();
  readonly #now: () => number;

  constructor(now: () => number = Date.now) {
    this.#now = now;
  }

  /** Takes the output of `logseq server list`. A server that was checked stays checked until it restarts. */
  learn(serverList: unknown): void {
    const known = this.#servers;
    const listed = (listedServers(serverList) ?? []).flatMap((row) => {
      const server = serverFrom(row);
      return server ? [server] : [];
    });
    this.#servers = new Map(
      listed
        .filter(([graph]) => listed.filter(([other]) => other === graph).length === 1)
        .map(([graph, server]) => {
          const before = known.get(graph);
          const isSame = before?.pid === server.pid && before.port === server.port && before.repo === server.repo;
          return [graph, isSame ? before : server];
        }),
    );
  }

  /** Null when the command has to do this read. */
  async read(request: CliRequest, timeoutMs: number, runCommand: RunCommand): Promise<CliResult | null> {
    const query = queryOf(request);
    const server = query && (await this.checkedServer(request.graph, timeoutMs, runCommand));
    if (!server) return null;

    const started = Date.now();

    try {
      const result = await queryGraphServer(server, query, timeoutMs);
      return readResult({ ok: true, exitCode: 0, json: { status: 'ok', data: { result } } }, started);
    } catch (error) {
      if (!(error instanceof GraphServerTimeout)) return null;

      return readResult({ ok: false, exitCode: -1, json: null, stderr: `timed out after ${timeoutMs} ms` }, started);
    }
  }

  /** The server of a graph, once its answers were compared with those of the command. */
  async checkedServer(graph: string | null, timeoutMs: number, runCommand: RunCommand): Promise<GraphServer | null> {
    const server = graph === null ? undefined : this.#servers.get(graph);
    if (!server) return null;

    const isGood = await this.#isChecked(server, () => answersLikeCommand(server, timeoutMs, runCommand));
    return isGood ? server : null;
  }

  async #isChecked(server: GraphServer, runCheck: () => Promise<boolean>): Promise<boolean> {
    const last = this.#checks.get(server);
    const isOld = last?.failedAt !== undefined && this.#now() - last.failedAt >= FAILED_CHECK_TTL_MS;
    const check: Check = last && !isOld ? last : { isGood: runCheck() };
    this.#checks.set(server, check);

    const isGood = await check.isGood;
    if (!isGood) check.failedAt ??= this.#now();

    return isGood;
  }
}

/** The privacy rules find their properties through this list, so a server that answers it differently is not used. */
async function answersLikeCommand(server: GraphServer, timeoutMs: number, runCommand: RunCommand): Promise<boolean> {
  const query = { query: PROPERTIES_QUERY };

  try {
    const expected = await runCommand(query);
    const rows = readRecord(readRecord(expected.json).data).result;
    if (!expected.ok || !Array.isArray(rows) || rows.length === 0) return false;
    if (isDeepStrictEqual(await queryGraphServer(server, query, timeoutMs), rows)) return true;

    log.warn('Graph server · answers differ from the logseq command, which does the reads now');
    return false;
  } catch {
    // Not an error for the reader: the command does the read, and shows its own error if there is one.
    return false;
  }
}

function readResult(
  result: Pick<CliResult, 'ok' | 'exitCode' | 'json'> & { stderr?: string },
  started: number,
): CliResult {
  return { stderr: '', stdout: '', ...result, durationMs: Date.now() - started };
}
