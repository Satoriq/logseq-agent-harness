import { homedir } from 'node:os';
import { setTimeout as wait } from 'node:timers/promises';
import { queryGraphServer } from '../../../orchestrator/src/tools/logseq-cli/graph-server-client.ts';
import type { GraphServerAddress } from '../../../orchestrator/src/tools/logseq-cli/graph-server-client.ts';
import { runCliProgram } from '../../../orchestrator/src/tools/logseq-cli/cli-process.ts';
import { resolveCliProgram } from '../../../orchestrator/src/tools/logseq-cli/windows-launcher.ts';
import { defaultProgram } from '../../../orchestrator/src/runtime/program-lookup.ts';
import { readList, readRecord } from '../../../core/src/shared/field-readers.ts';
import { PRACTICE_ERROR } from './practice-constants.ts';

const CLI_TIMEOUT_MS = 120_000;
const QUERY_TIMEOUT_MS = 30_000;
/** On a busy computer it can take a moment until Logseq lists a server that it has started. */
const SERVER_ATTEMPTS = 10;
const SERVER_PAUSE_MS = 500;
/** What Logseq answers when it should stop a server that does not run. */
const NO_SERVER_CODE = 'server-not-found';

/** The practice graph itself did not work. That says nothing about the assistant or the program around it. */
export class PracticeFailure extends Error {}

/** The user's own `logseq` program. */
export const logseqProgram = (): string => defaultProgram('logseq', { platform: process.platform, home: homedir() });

/** Runs Logseq's own program on the graphs in one throwaway folder. It never sees the user's graphs. */
export class LogseqRoot {
  readonly folder: string;
  readonly #servers = new Map<string, GraphServerAddress>();

  constructor(folder: string) {
    this.folder = folder;
  }

  async run(args: readonly string[]): Promise<unknown> {
    const program = await resolveCliProgram(logseqProgram());
    if (!program) throw new PracticeFailure(PRACTICE_ERROR.cli);

    const { ok, json, stdout, stderr } = await runCliProgram(
      program,
      [...args, `--root-dir=${this.folder}`, '--output=json', `--timeout-ms=${CLI_TIMEOUT_MS}`],
      CLI_TIMEOUT_MS,
    );
    if (!ok) throw new PracticeFailure(`${PRACTICE_ERROR.cli} (${args.slice(0, 2).join(' ')}): ${stdout || stderr}`);

    return json;
  }

  /** Starts the graph's server when none runs, and says where it is. */
  async #startServer(graph: string): Promise<GraphServerAddress | null> {
    await this.run(['server', 'start', `--graph=${graph}`]);
    const { servers } = readRecord(readRecord(await this.run(['server', 'list'])).data);
    const entry = readList(servers)
      .map(readRecord)
      .find((server) => server.graph === graph);
    return typeof entry?.repo === 'string' && typeof entry.port === 'number'
      ? { repo: entry.repo, port: entry.port }
      : null;
  }

  async serverOf(graph: string): Promise<GraphServerAddress> {
    for (let attempt = 0; attempt < SERVER_ATTEMPTS; attempt += 1) {
      const address = this.#servers.get(graph) ?? (await this.#startServer(graph));

      if (address) {
        this.#servers.set(graph, address);
        return address;
      }

      await wait(SERVER_PAUSE_MS);
    }

    throw new PracticeFailure(PRACTICE_ERROR.noServer);
  }

  async query(graph: string, query: string, ...inputs: readonly unknown[]): Promise<unknown> {
    const request = inputs.length === 0 ? { query } : { query, inputs: JSON.stringify(inputs) };
    const server = await this.serverOf(graph);
    return queryGraphServer(server, request, QUERY_TIMEOUT_MS).catch((cause: unknown) => {
      throw new PracticeFailure(PRACTICE_ERROR.query, { cause });
    });
  }

  /** The files of a graph can only be copied or deleted while no server has them open. */
  async stopServer(graph: string): Promise<void> {
    this.#servers.delete(graph);
    await this.run(['server', 'stop', `--graph=${graph}`]).catch((failure: PracticeFailure) => {
      // Fine when nothing has needed the graph yet.
      if (!failure.message.includes(NO_SERVER_CODE)) throw failure;
    });
  }
}
