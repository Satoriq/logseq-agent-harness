import { spawn } from 'node:child_process';
import type { ChildProcess } from 'node:child_process';
import { once } from 'node:events';
import { chmod, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { createServer } from 'node:net';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as wait } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import type { AuditEntry } from '../../../core/src/contracts/audit.ts';
import { OrchestratorTransport } from '../../src/transport/orchestrator-client/orchestrator-transport.ts';
import { OrchestratorClient } from '../../src/transport/orchestrator-client/index.ts';
import type { GraphPlace } from '../logseq-app.ts';
import { logseqProgram, PracticeFailure } from '../practice/logseq-root.ts';
import { AGENT_ERROR, GRAPH_READS_AT_ONCE, REQUEST_TIMEOUT_MS } from './agent-constants.ts';

const ORCHESTRATOR_PROGRAM = fileURLToPath(
  new URL('../../../orchestrator/bin/logseq-ai-orchestrator.ts', import.meta.url),
);
const AGENT_FOLDER = join(tmpdir(), 'logseq-ai-agent-evals');
const ORCHESTRATOR_VARIABLE = { dataFolder: 'LOGSEQ_AI_DATA_DIR', logLevel: 'LOGSEQ_AI_LOG_LEVEL' } as const;
const SCRIPT_FILE = { logseqBin: 'logseq.sh', claudeBin: 'claude.sh' } as const;
const EXECUTABLE_MODE = 0o700;
/** Together 45 seconds: with little memory left, a start has taken more than 15. */
const START_ATTEMPTS = 300;
const START_POLL_MS = 150;
const SINGLE_QUOTE = /'/gu;

export const shellText = (text: string): string => `'${text.replace(SINGLE_QUOTE, String.raw`'\''`)}'`;

/** A script that runs the `logseq` program, but only its reads, and only in the data folder of the test copy. */
export function readOnlyLogseq(program: string, dataFolder: string): string {
  return `#!/bin/sh
case "$1 $2" in
  list\\ *|search\\ *|show\\ *|query\\ *|"graph list"|"server list") ;;
  *) echo "The agent evals only read." >&2; exit 1 ;;
esac
exec ${shellText(program)} "$@" --root-dir=${shellText(dataFolder)}
`;
}

export type OrchestratorSetup = {
  /**
   * The Orchestrator's data folder, which must not be there yet. Use the same few names again and again: Claude Code
   * keeps a folder of its own for every place it runs in.
   */
  folder: string;
  graph: string;
  /** The Orchestrator itself. The one of this repository when left out. */
  program?: string;
  /** The scripts that the Orchestrator starts in place of the two programs. Claude's own one when left out. */
  scripts: { logseqBin: string; claudeBin?: string };
  /** More for config.json. */
  config?: Record<string, unknown>;
  /** Arguments for Node before the Orchestrator's own, and variables that only this Orchestrator gets. */
  nodeArguments?: readonly string[];
  environment?: Record<string, string>;
};

/** For questions that only read the example graph. */
export const readOnlySetup = ({ name, dataFolder }: GraphPlace): OrchestratorSetup => ({
  folder: AGENT_FOLDER,
  graph: name,
  scripts: { logseqBin: readOnlyLogseq(logseqProgram(), dataFolder) },
  config: { memoryPage: null },
});

const addressOf = (port: number): string => `http://127.0.0.1:${port}`;

async function freePort(): Promise<number> {
  const server = createServer().listen(0, '127.0.0.1');
  await once(server, 'listening');
  const { port } = server.address() as AddressInfo;
  server.close();
  await once(server, 'close');
  return port;
}

/** Fails when the folder is there: a second run in the same folder would take the first one's chats away. */
async function makeDataFolder({ folder, graph, scripts, config }: OrchestratorSetup): Promise<void> {
  await mkdir(folder, { mode: EXECUTABLE_MODE }).catch(() => {
    throw new Error(`Another run is going on, or the last one was cut off. If not, delete ${folder}`);
  });
  const programs: Record<string, string> = {};

  for (const name of ['logseqBin', 'claudeBin'] as const) {
    const text = scripts[name];
    if (text === undefined) continue;

    programs[name] = join(folder, SCRIPT_FILE[name]);
    await writeFile(programs[name], text);
    await chmod(programs[name], EXECUTABLE_MODE);
  }

  await writeFile(
    join(folder, 'config.json'),
    JSON.stringify({ graph, ...programs, cliConcurrency: GRAPH_READS_AT_ONCE, webSearch: false, ...config }),
  );
}

function launch({ folder, program = ORCHESTRATOR_PROGRAM, ...setup }: OrchestratorSetup, port: number): ChildProcess {
  const { nodeArguments = [], environment } = setup;
  return spawn(process.execPath, [...nodeArguments, program, 'start', '--port', String(port)], {
    env: {
      ...process.env,
      ...environment,
      [ORCHESTRATOR_VARIABLE.dataFolder]: folder,
      [ORCHESTRATOR_VARIABLE.logLevel]: 'error',
    },
    stdio: ['ignore', 'ignore', 'inherit'],
  });
}

/** Waits until the Orchestrator answers. From then on its token is there. */
async function readToken(folder: string, port: number): Promise<string> {
  const visitor = new OrchestratorClient({ baseUrl: addressOf(port), token: '' });

  for (let attempt = 0; attempt < START_ATTEMPTS; attempt += 1) {
    if (await visitor.health().catch(() => null)) {
      const file = await readFile(join(folder, 'secrets', 'tokens.json'), 'utf8');
      return (JSON.parse(file) as { plugin: string }).plugin;
    }

    await wait(START_POLL_MS);
  }

  throw new PracticeFailure(AGENT_ERROR.noStart);
}

type RunningOrchestrator = {
  setup: OrchestratorSetup;
  port: number;
  client: OrchestratorClient;
  program: ChildProcess;
};

/**
 * The Orchestrator from this repository, started a second time next to the user's own. It has its own data folder and
 * port, and it only reaches the graph that the setup names. The chats go through the plugin's own client.
 */
export class EvalOrchestrator {
  readonly client: OrchestratorClient;
  readonly #setup: OrchestratorSetup;
  readonly #port: number;
  #process: ChildProcess;

  private constructor({ setup, port, client, program }: RunningOrchestrator) {
    this.client = client;
    this.#setup = setup;
    this.#port = port;
    this.#process = program;
  }

  static async start(setup: OrchestratorSetup): Promise<EvalOrchestrator> {
    await makeDataFolder(setup);
    // A port other than the one in config.json: such an Orchestrator leaves the login item and the helper app alone.
    const port = await freePort();
    const program = launch(setup, port);

    try {
      const client = new OrchestratorClient({
        baseUrl: addressOf(port),
        token: await readToken(setup.folder, port),
        requestPolicy: () => ({ timeoutMs: REQUEST_TIMEOUT_MS, retries: 0 }),
      });
      await client.saveAiTagEnabled(false);
      return new EvalOrchestrator({ setup, port, client, program });
    } catch (error) {
      program.kill();
      await rm(setup.folder, { recursive: true, force: true });
      throw error;
    }
  }

  get folder(): string {
    return this.#setup.folder;
  }

  get address(): string {
    return addressOf(this.#port);
  }

  /** For settings that the panel's client has no method for. */
  async saveSettings(settings: Record<string, unknown>): Promise<void> {
    const token = await readToken(this.folder, this.#port);
    const transport = new OrchestratorTransport({ baseUrl: this.address, token });
    await transport.request({ method: 'POST', path: '/v1/settings', body: settings });
  }

  /** What the Orchestrator wrote down about one chat: which tool sent which notes to the model. */
  async audit(chatId: string): Promise<AuditEntry[]> {
    const text = await readFile(join(this.folder, 'audit.jsonl'), 'utf8').catch(() => '');
    return text
      .split('\n')
      .filter((line) => line.includes(chatId))
      .map((line) => JSON.parse(line) as AuditEntry);
  }

  /** Ends the program and starts it again with the same chats. `SIGKILL` is a crash: it cannot tidy up. */
  async restart(environment: Record<string, string> = {}, signal: NodeJS.Signals = 'SIGTERM'): Promise<void> {
    await this.#end(signal);
    const setup = { ...this.#setup, environment: { ...this.#setup.environment, ...environment } };
    this.#process = launch(setup, this.#port);
    await readToken(this.folder, this.#port);
  }

  async #end(signal?: NodeJS.Signals): Promise<void> {
    const ended = once(this.#process, 'exit');
    if (this.#process.exitCode === null && this.#process.kill(signal)) await ended;
  }

  async stop(): Promise<void> {
    await this.#end();
    await rm(this.folder, { recursive: true, force: true });
  }
}
