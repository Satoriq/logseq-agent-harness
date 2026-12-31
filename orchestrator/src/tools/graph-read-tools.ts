import { AsyncLocalStorage } from 'node:async_hooks';
import { log } from '../observability/orchestrator-logger/index.ts';
import { listedServers, measurements, workerSummary } from './logseq-cli/diagnostics.ts';
import { readRecord, readText } from '../../../core/src/shared/field-readers.ts';
import { GraphError } from '../../../core/src/graph/graph-query.ts';
import { readTools as sharedReadTools } from '../../../core/src/tools/graph-read-tools.ts';
import { getPagesTool } from './get-pages-tool.ts';
import type { PageBatchDeps } from './get-pages-tool.ts';
import type { ToolDef } from './tool-contracts/index.ts';

/** Compatibility exports while browser-safe graph read tools move into core. */
export { tagSuffix, valueText } from '../../../core/src/tools/graph-read-tools.ts';
export type { PropertyMode, ReadToolDeps } from '../../../core/src/tools/graph-read-contracts.ts';

const DEFAULT_TTL_MS = 10_000;

/** The reads of both engines, and the one that only pays off here: several pages in one read. */
export function readTools(dependencies: PageBatchDeps): ToolDef[] {
  return [...sharedReadTools(dependencies), getPagesTool(dependencies)];
}

/** A graph by name, and the data folder of the Logseq app that has it; null is the default folder. */
export type GraphPlace = { graph: string; root: string | null };

/** The only graph that some work may touch. Without `root`, a graph of the name in any folder will do. */
export type OnlyGraph = {
  graph: string;
  root?: string | null;
  /** Called for each refusal, with the graph that is open instead. Its text is what the caller is told. */
  refuse: (open: GraphPlace) => string;
};

const onlyGraph = new AsyncLocalStorage<OnlyGraph>();

export type GraphGuardPort = {
  readonly graph: string | null;
  /** The data folder of the Logseq app that has the graph; null is the default one. */
  readonly root: string | null;
  onMove(listener: (graph: string) => void): void;
  ensureGraphOpen(): Promise<void>;
  /** Runs work that belongs to one graph. Each of its reads and changes is refused once another one is open. */
  runOnlyIn<Result>(only: OnlyGraph, work: () => Promise<Result>): Promise<Result>;
  selectOpenGraph(graph: string, root?: string | null): Promise<void>;
  refresh(): Promise<void>;
  followActiveGraph(graph?: string, root?: string | null): Promise<void>;
};

type GraphGuardOptions = {
  graph: string | null;
  root?: string | null;
  /** The running servers of one data folder. */
  serverList: (root: string | null) => Promise<{ ok: boolean; json: unknown }>;
  ttlMs?: number;
  /** Whether Logseq has a graph of this name, open or not. Null when Logseq did not answer. */
  registered?: (name: string, root: string | null) => Promise<boolean | null>;
  /** Whether the notes of the graph may be read now. Left out where no Logseq window decides it. */
  mayRead?: (place: { graph: string | null; root: string | null }) => boolean;
};

/**
 * The one graph that the Orchestrator reads and changes. Only a caller that names another graph moves it: a graph that
 * does not answer is never swapped for one that does, because the next change would land in the wrong notes.
 */
export class GraphGuard implements GraphGuardPort {
  readonly ttlMs: number;
  #graph: string | null;
  #root: string | null;
  readonly #serverList: GraphGuardOptions['serverList'];
  #okUntil = 0;
  #moved: ((graph: string) => void)[] = [];
  readonly #registered: GraphGuardOptions['registered'];
  readonly #mayRead: GraphGuardOptions['mayRead'];
  #selected = false;
  /** The graph that the window went to, while Logseq has not confirmed it. The one before is not used any more. */
  #awaited: { graph: string; root: string | null | undefined } | null = null;
  #pending: Promise<void> = Promise.resolve();

  /** A slow lookup for the previous graph must never finish after a newer selection. */
  #ordered(check: () => Promise<void>): Promise<void> {
    const queued = this.#pending.then(check);
    this.#pending = queued.catch(() => undefined);
    return queued;
  }

  constructor(options: GraphGuardOptions) {
    this.#graph = options.graph;
    this.#root = options.root ?? null;
    this.#serverList = options.serverList;
    this.ttlMs = options.ttlMs ?? DEFAULT_TTL_MS;
    this.#registered = options.registered;
    this.#mayRead = options.mayRead;
  }

  get graph(): string | null {
    return this.#graph;
  }

  get root(): string | null {
    return this.#root;
  }

  onMove(listener: (graph: string) => void): void {
    this.#moved.push(listener);
  }

  async #isRunning({ graph, root }: GraphPlace): Promise<boolean> {
    const result = await this.#serverList(root).catch(() => null);
    const servers = result?.ok ? (listedServers(result.json) ?? []) : [];
    if (servers.some((server) => readText(readRecord(server).graph) === graph)) return true;

    const details = result ? measurements(result) : 'server-list-exception';
    log.warn(`Graph discovery · selected worker absent · ${details} ${workerSummary(result?.json)}`);
    return false;
  }

  /** A graph without a running server is fine: the command starts one for it. */
  async #requireKnown(place: GraphPlace): Promise<void> {
    if (await this.#isRunning(place)) return;

    const isRegistered = await this.#registered?.(place.graph, place.root);
    if (isRegistered) return;

    if (isRegistered === null) {
      log.warn('Graph selection · busy');
      throw new GraphError('busy', 'Logseq took too long to answer. Try again in a minute.');
    }

    log.warn('Graph selection · graph-unavailable');
    throw new GraphError(
      'graph-unavailable',
      'Logseq could not find the selected database. Check the graph name and CLI access.',
    );
  }

  /** The same name in another data folder is another graph: what ran for the first one ends too. */
  #moveTo({ graph, root }: GraphPlace): void {
    if (this.#graph === graph && this.#root === root) return;

    this.#graph = graph;
    this.#root = root;
    for (const listener of this.#moved) listener(graph);
  }

  /** Every read and change of notes waits for this. */
  ensureGraphOpen(): Promise<void> {
    return this.#ordered(async () => {
      await this.#ensureOpen();
      this.#requireOnlyGraph();
      this.#requireReadable();
    });
  }

  runOnlyIn<Result>(only: OnlyGraph, work: () => Promise<Result>): Promise<Result> {
    return onlyGraph.run(only, async () => {
      await this.ensureGraphOpen();
      return work();
    });
  }

  #requireOnlyGraph(): void {
    const only = onlyGraph.getStore();
    if (!only) return;

    const graph = this.#graph ?? '';
    if (only.graph === graph && (only.root === undefined || only.root === this.#root)) return;

    log.warn('Graph selection · other-graph');
    throw new GraphError('other-graph', only.refuse({ graph, root: this.#root }));
  }

  /** Checked last, because the graph can have moved just now. */
  #requireReadable(): void {
    if (this.#mayRead?.({ graph: this.#graph, root: this.#root }) !== false) return;

    log.warn('Graph selection · privacy-lists-pending');
    throw new GraphError(
      'lists-pending',
      'Logseq has not sent the privacy lists of this graph yet. Try again in a minute.',
    );
  }

  async #ensureOpen(): Promise<void> {
    if (this.#awaited) return this.#select(this.#awaited.graph, this.#awaited.root);

    if (this.#graph === null) {
      log.warn('Graph selection · no-graph');
      throw new GraphError('no-graph', 'Set "graph" in config.json (use your sandbox graph while testing).');
    }

    if (Date.now() < this.#okUntil) return;

    await this.#requireKnown({ graph: this.#graph, root: this.#root });
    this.#okUntil = Date.now() + this.ttlMs;
  }

  /** Without a `root`, a graph of the name that is already followed stays where it is. */
  selectOpenGraph(graph: string, root?: string | null): Promise<void> {
    return this.#ordered(() => this.#select(graph, root));
  }

  /** The window's graph, or without one a look at the current graph that a recent selection already answers. */
  followActiveGraph(graph?: string, root?: string | null): Promise<void> {
    return this.#ordered(async () => {
      if (
        this.#selected &&
        Date.now() < this.#okUntil &&
        (graph === undefined || (graph === this.#graph && (root === undefined || root === this.#root)))
      ) {
        return;
      }

      if (graph === undefined) {
        this.#okUntil = 0;
        await this.#ensureOpen();
        return;
      }

      this.#awaited = { graph, root };
      await this.#select(graph, root);
      this.#selected = true;
    });
  }

  async #select(graph: string, root: string | null = graph === this.#graph ? this.#root : null): Promise<void> {
    this.#selected = false;
    this.#okUntil = 0;

    if (!graph.trim()) {
      log.warn('Graph selection · bad-graph');
      throw new GraphError('bad-graph', 'invalid active graph');
    }

    await this.#requireKnown({ graph, root });
    this.#awaited = null;
    this.#moveTo({ graph, root });
    this.#okUntil = Date.now() + this.ttlMs;
  }

  /** Looks now, instead of trusting the last look. */
  refresh(): Promise<void> {
    return this.#ordered(async () => {
      this.#okUntil = 0;
      await this.#ensureOpen();
      this.#requireReadable();
    });
  }
}
