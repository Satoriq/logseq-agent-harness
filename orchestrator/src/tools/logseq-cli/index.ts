import { GraphDiagnostics } from './diagnostics.ts';
import type { CliRun } from './diagnostics.ts';
import { graphReadScope, retryGraphRead } from './retry.ts';
import { basename, isAbsolute } from 'node:path';
import { UUID_PATTERN } from '../../../../core/src/shared/guards.ts';
import { GraphServerReads } from './graph-server-reads.ts';
import { sendGraphBatch } from './graph-server-batch.ts';
import type { BatchOutcome, GraphBatch } from './graph-server-batch.ts';
import type { GraphQuery } from './graph-server-client.ts';
import { runCliProgram } from './cli-process.ts';
import { resolveCliProgram } from './windows-launcher.ts';
import type { CliRequest, CliResult, LogseqCliOptions } from './types.ts';
import { MS_PER_SECOND } from '../../../../core/src/shared/units.ts';

export type { BatchOutcome, BlockGuard, BlockOperation, GraphBatch, OperationValue } from './graph-server-batch.ts';
export type { CliRequest, CliResult, CliValue, LogseqCliOptions } from './types.ts';

/**
 * The ONLY code in the orchestrator that runs the `logseq` CLI, through `cli-process.ts`. Fixed queries marked `viaServer`
 * may skip it and ask the same local server that the CLI asks (`graph-server-reads.ts`). Approved edits and deletions
 * go there as one guarded batch (`graph-server-batch.ts`), or through the CLI when that isn't possible.
 *
 * Safety rules:
 * - execFile with an argument array, never a shell.
 * - Only allowlisted subcommands, and per-subcommand allowlisted options
 *   (mirrors cli/lib/cli_parse.ml in Logseq's source).
 * - Every option is passed as ONE argv element `--key=value`. The CLI treats
 *   `--key value` where value starts with "-" as a new option, so model text
 *   such as "--graph=Other" could otherwise inject an option. With `--key=value`
 *   everything after the first "=" is the value.
 * - No positional arguments are ever passed.
 * - Write subcommands need an explicit `allowWrite` from the write path (step 3)
 *   and a graph listed in `writeGraphs`.
 */

/** The CLI's own timeout ends this much before ours, so it can report the failure itself. */
const CLI_TIMEOUT_MARGIN_MS = MS_PER_SECOND;
const MIN_CLI_TIMEOUT_MS = MS_PER_SECOND;

export class CliError extends Error {}

const READ_COMMANDS: Record<string, readonly string[]> = {
  'list page': [
    'fields',
    'limit',
    'offset',
    'sort',
    'order',
    'expand',
    'include-built-in',
    'include-journal',
    'journal-only',
    'include-hidden',
    'updated-after',
    'created-after',
  ],
  'list tag': [
    'fields',
    'limit',
    'offset',
    'sort',
    'order',
    'expand',
    'include-built-in',
    'with-properties',
    'with-extends',
  ],
  'list property': [
    'fields',
    'limit',
    'offset',
    'sort',
    'order',
    'expand',
    'include-built-in',
    'with-classes',
    'with-type',
  ],
  'list task': ['fields', 'limit', 'offset', 'sort', 'order', 'status', 'priority', 'content'],
  'list node': ['fields', 'limit', 'offset', 'sort', 'order', 'tags', 'properties'],
  'search block': ['content', 'include-hidden'],
  'search page': ['content', 'include-hidden'],
  'search property': ['content', 'include-hidden'],
  'search tag': ['content', 'include-hidden'],
  show: ['id', 'uuid', 'page', 'page-hierarchy', 'linked-references', 'ref-id-footer', 'level'],
  query: ['query', 'name', 'inputs'],
  'query list': [],
};

const WRITE_COMMANDS: Record<string, readonly string[]> = {
  'upsert block': [
    'id',
    'uuid',
    'target-id',
    'target-uuid',
    'target-page',
    'pos',
    'content',
    'blocks',
    'blocks-file',
    'dry-run',
    'update-tags',
    'update-properties',
    'remove-tags',
    'remove-properties',
  ],
  'upsert asset': ['path', 'target-uuid', 'target-page', 'pos', 'content'],
  'upsert page': ['id', 'page', 'update-tags', 'update-properties', 'remove-tags', 'remove-properties'],
  'upsert task': [
    'id',
    'uuid',
    'page',
    'content',
    'target-id',
    'target-uuid',
    'target-page',
    'pos',
    'status',
    'priority',
    'scheduled',
    'deadline',
    'no-status',
    'no-priority',
    'no-scheduled',
    'no-deadline',
  ],
  'upsert tag': ['id', 'name', 'add-properties', 'remove-properties'],
  'upsert property': ['id', 'name', 'type', 'cardinality', 'hide', 'public'],
  'remove block': ['id', 'uuid'],
  // Deliberately no --force: page removal goes to Logseq's recycle bin.
  'remove page': ['id'],
};

/** Read-only commands `doctor` may run. Never graph/server/sync/login/agent/skill install. */
const DOCTOR_COMMANDS = new Set(['--version', 'graph list', 'server list', 'server list --output=json']);

const OPTION_KEY_RE = /^[a-z][a-z0-9-]{0,40}$/;
/** Logseq copies the file into the graph, so it may only be one that the Orchestrator wrote for this. */
const ORCHESTRATOR_IMAGE_FILE = new RegExp(`^image-${UUID_PATTERN}-\\d+\\.(?:jpg|png|gif|webp)$`, 'i');
const MAX_VALUE_LENGTH = 200_000;

export function isWriteCommand(command: readonly string[]): boolean {
  return Object.hasOwn(WRITE_COMMANDS, command.join(' '));
}

function allowedOptions(command: readonly string[]): readonly string[] | null {
  const key = command.join(' ');
  if (Object.hasOwn(READ_COMMANDS, key)) return READ_COMMANDS[key] ?? null;
  if (Object.hasOwn(WRITE_COMMANDS, key)) return WRITE_COMMANDS[key] ?? null;

  return null;
}

function checkValue(key: string, value: string): void {
  if (value.length > MAX_VALUE_LENGTH) throw new CliError(`option --${key} is too long`);
  if (value.includes('\0')) throw new CliError(`option --${key} contains a NUL byte`);
}

function requireOrchestratorImage(path: string): void {
  if (!isAbsolute(path) || !ORCHESTRATOR_IMAGE_FILE.test(basename(path))) {
    throw new CliError('option --path must be an image that the Orchestrator wrote');
  }
}

function requireApprovedWrite(request: Pick<CliRequest, 'allowWrite' | 'graph'>, writeGraphs: readonly string[]): void {
  if (request.allowWrite !== true) throw new CliError('write commands need an approved write');

  if (request.graph === null || !writeGraphs.includes(request.graph)) {
    throw new CliError(`graph ${JSON.stringify(request.graph)} is not in writeGraphs`);
  }
}

function optionArguments({ command, options }: CliRequest, allowedKeys: readonly string[]): string[] {
  const optionList: string[] = [];

  for (const [key, value] of Object.entries(options ?? {})) {
    if (value === undefined) continue;

    if (!OPTION_KEY_RE.test(key) || !allowedKeys.includes(key)) {
      throw new CliError(`option --${key} is not allowed for logseq ${command.join(' ')}`);
    }

    const text = String(value);
    checkValue(key, text);
    if (key === 'path') requireOrchestratorImage(text);

    optionList.push(`--${key}=${text}`);
  }

  return optionList;
}

/**
 * Builds the argv for a request. Exported for tests.
 * Global options come first, then the subcommand, then its options, all as --key=value.
 */
export function buildArgv(request: CliRequest, writeGraphs: readonly string[]): string[] {
  const { command, graph } = request;
  const allowedKeys = allowedOptions(command);
  if (!allowedKeys) throw new CliError(`logseq ${command.join(' ')} is not an allowed command`);
  if (isWriteCommand(command)) requireApprovedWrite(request, writeGraphs);
  if (graph !== null) checkValue('graph', graph);

  return [
    ...command,
    ...(graph === null ? [] : [`--graph=${graph}`]),
    '--output=json',
    ...optionArguments(request, allowedKeys),
  ];
}

function rootArguments(root: string | null): string[] {
  return root === null ? [] : [`--root-dir=${root}`];
}

const SERVER_LIST = 'server list';

/** What one start of the command needs besides its arguments. */
type CommandRun = Pick<CliRun, 'operation' | 'attempt'> & { root: string | null };

/** The name a diagnostic command has in the log. Its arguments stay out. */
function diagnosticOperation(command: string): string {
  if (command === 'graph list') return command;

  return command.startsWith(SERVER_LIST) ? SERVER_LIST : 'diagnostic';
}

/** Small semaphore so the CLI (an Electron-as-Node process) never runs many copies at once. */
class Limiter {
  #max: number;
  #running = 0;
  #queue: (() => void)[] = [];

  constructor(max: number) {
    this.#max = Math.max(1, max);
  }

  async run<T>(operation: () => Promise<T>): Promise<T> {
    if (this.#running >= this.#max) {
      await new Promise<void>((resolve) => this.#queue.push(resolve));
    }

    this.#running += 1;

    try {
      return await operation();
    } finally {
      this.#running -= 1;
      this.#queue.shift()?.();
    }
  }
}

export class LogseqCli {
  readonly bin: string;
  #writeGraphs: readonly string[];
  readonly #diagnostics = new GraphDiagnostics();
  #timeoutMs: number;
  #limiter: Limiter;
  readonly #limits: LogseqCliOptions['limits'];
  /** One per data folder: two folders can each have a graph of the same name. */
  readonly #serverReads = new Map<string | null, GraphServerReads>();
  #root: string | null = null;

  constructor(options: LogseqCliOptions) {
    if (!isAbsolute(options.bin)) throw new CliError('logseqBin must be an absolute path');

    this.bin = options.bin;
    this.#writeGraphs = options.writeGraphs;
    this.#timeoutMs = options.timeoutMs;
    this.#limits = options.limits;
    this.#limiter = new Limiter(options.concurrency);
  }

  /** The data folder for requests that name none. It comes from the plugin, never from a model. */
  useRoot(root: string | null): void {
    if (root !== null && !isAbsolute(root)) throw new CliError('the graph folder must be an absolute path');

    this.#root = root;
  }

  #serverReadsOf(root: string | null): GraphServerReads {
    const known = this.#serverReads.get(root) ?? new GraphServerReads();
    this.#serverReads.set(root, known);
    return known;
  }

  run(request: CliRequest): Promise<CliResult> {
    const commandArguments = buildArgv(request, this.#writeGraphs);
    // Decided now: the Orchestrator may follow another folder by the time this request gets its turn.
    const { root = this.#root } = request;
    return this.#runChecked({ ...request, root }, commandArguments);
  }

  async #runChecked(request: CliRequest & { root: string | null }, commandArguments: string[]): Promise<CliResult> {
    const limits = graphReadScope.getStore()?.limits ?? (await this.#limits?.());
    // The CLI's own --timeout-ms goes first, a little shorter than our kill timer.
    const timeoutMs =
      request.timeoutMs ?? (limits?.graphWaitSeconds ? limits.graphWaitSeconds * MS_PER_SECOND : this.#timeoutMs);
    commandArguments.splice(
      request.command.length,
      0,
      `--timeout-ms=${Math.max(MIN_CLI_TIMEOUT_MS, timeoutMs - CLI_TIMEOUT_MARGIN_MS)}`,
    );
    const operation = request.command.join(' ');
    let attempt = 0;
    const { root } = request;
    const run = () =>
      this.#limiter.run(
        async () =>
          (await this.#readViaServer(request, timeoutMs)) ??
          (await this.#exec(commandArguments, timeoutMs, { operation, root, attempt: ++attempt })),
      );
    return isWriteCommand(request.command) ? run() : retryGraphRead(run, limits?.retryAttempts ?? 0);
  }

  /** Runs inside a place of the limiter, so its own command must not wait for another one. */
  async #readViaServer(request: CliRequest & { root: string | null }, timeoutMs: number): Promise<CliResult | null> {
    if (!request.viaServer || isWriteCommand(request.command)) return null;

    return this.#serverReadsOf(request.root).read(request, timeoutMs, this.#queryCommand(request, timeoutMs));
  }

  #queryCommand(
    { graph, root }: { graph: string | null; root: string | null },
    timeoutMs: number,
  ): (query: GraphQuery) => Promise<CliResult> {
    return ({ query, inputs }) =>
      this.#exec(buildArgv({ command: ['query'], graph, options: { query, inputs } }, this.#writeGraphs), timeoutMs, {
        operation: 'query',
        root,
        attempt: 1,
      });
  }

  /** Approved changes as one guarded batch. The same rules as for a write command: approved, and a graph you allow. */
  async applyBatch(batch: GraphBatch): Promise<BatchOutcome> {
    requireApprovedWrite(batch, this.#writeGraphs);
    const timeoutMs = this.#timeoutMs;
    const { graph, root = this.#root } = batch;
    return this.#limiter.run(async () => {
      const server = await this.#serverReadsOf(root).checkedServer(
        graph,
        timeoutMs,
        this.#queryCommand({ graph, root }, timeoutMs),
      );
      return server ? sendGraphBatch(server, batch, timeoutMs) : 'unavailable';
    });
  }

  /** `logseq server list` as JSON: which process serves each graph of one data folder. */
  async serverList(root = this.#root): Promise<CliResult> {
    const run = { operation: SERVER_LIST, attempt: 1, root };
    const result = await this.#limiter.run(() => this.#exec(['server', 'list', '--output=json'], this.#timeoutMs, run));
    if (result.ok) this.#serverReadsOf(root).learn(result.json);

    return result;
  }

  /** For `doctor` only: a few fixed read-only commands and `--help` of allowed commands. */
  runDiagnostic(commandArguments: readonly string[], root = this.#root): Promise<CliResult> {
    const joined = commandArguments.join(' ');
    const isHelp =
      commandArguments.length >= 2 &&
      commandArguments[commandArguments.length - 1] === '--help' &&
      allowedOptions(commandArguments.slice(0, -1)) !== null;
    const isTopHelp = joined === '--help';

    if (!DOCTOR_COMMANDS.has(joined) && !isHelp && !isTopHelp) {
      throw new CliError(`diagnostic command not allowed: ${joined}`);
    }

    const run = { operation: diagnosticOperation(joined), attempt: 1, root };
    return this.#limiter.run(() => this.#exec([...commandArguments], this.#timeoutMs, run));
  }

  async #exec(commandArguments: string[], timeoutMs: number, { root, ...run }: CommandRun): Promise<CliResult> {
    const started = Date.now();
    let result: CliResult | undefined;

    try {
      const program = await resolveCliProgram(this.bin);

      if (!program) {
        throw new CliError(`${this.bin} is not the command Logseq installs. Open Logseq once to repair it.`);
      }

      result = await runCliProgram(program, [...commandArguments, ...rootArguments(root)], timeoutMs);
      return result;
    } finally {
      this.#diagnostics.record({ ...run, result, timeoutMs, elapsedMs: Date.now() - started });
    }
  }
}
