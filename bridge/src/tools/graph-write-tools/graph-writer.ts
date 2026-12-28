import { cliMessage, resultIds } from '../cli-result-utils.ts';
import type { BatchOutcome, CliRequest, CliResult, GraphBatch } from '../logseq-cli/index.ts';
import { ToolInputError } from '../tool-contracts/index.ts';
import type { WriteToolDeps } from './types.ts';

/** Runs approved CLI writes in one graph. */
export class GraphWriter {
  readonly dependencies: WriteToolDeps;
  readonly graph: string;
  /** Kept from the start, so a later step can't land in a graph of the same name in another folder. */
  readonly root: string | null | undefined;
  #reportWritten: ((ids: number[]) => void) | null = null;

  constructor(dependencies: WriteToolDeps, graph: string) {
    this.dependencies = dependencies;
    this.graph = graph;
    this.root = dependencies.graphRoot;
  }

  /** A writer for the open graph, refused unless the user allows writes there. */
  static forOpenGraph(dependencies: WriteToolDeps): GraphWriter {
    const { graph, writeGraphs } = dependencies;
    if (graph === null) throw new ToolInputError('Writes are turned off (no graph configured).');

    if (!writeGraphs.includes(graph)) {
      throw new ToolInputError(
        `Writes are turned off for the graph "${graph}". The user can allow them in the plugin settings, under Privacy rules.`,
      );
    }

    return new GraphWriter(dependencies, graph);
  }

  /** The graph this writer is for, for a request or a batch. */
  get place(): { graph: string; root?: string | null } {
    return { graph: this.graph, ...(this.root === undefined ? {} : { root: this.root }) };
  }

  get isForOpenGraph(): boolean {
    return this.dependencies.graph === this.graph && this.dependencies.graphRoot === this.root;
  }

  /** Tells the caller which entities every later command wrote. */
  reportWrites(report: (ids: number[]) => void): void {
    this.#reportWritten = report;
  }

  run(command: CliRequest['command'], options: CliRequest['options']): Promise<CliResult> {
    return this.dependencies.run({ command, ...this.place, allowWrite: true, ...(options ? { options } : {}) });
  }

  /** Runs the command and throws Logseq's own message, after `failurePrefix`, when it's refused. */
  async apply(command: CliRequest['command'], options: CliRequest['options'], failurePrefix = ''): Promise<CliResult> {
    const cliResult = await this.run(command, options);
    if (!cliResult.ok) throw new Error(`${failurePrefix}${cliMessage(cliResult)}`);

    this.#reportWritten?.(resultIds(cliResult.json));
    return cliResult;
  }

  /** Whether changes can go to Logseq as one guarded batch, which can also be taken back. */
  get canBatch(): boolean {
    return this.dependencies.applyBatch !== undefined;
  }

  async applyBatch(batch: Pick<GraphBatch, 'guards' | 'operations'>): Promise<BatchOutcome> {
    return (await this.dependencies.applyBatch?.({ ...batch, ...this.place, allowWrite: true })) ?? 'unavailable';
  }

  /** Which blocks a batch wrote: its answer doesn't say. */
  reportBatch(ids: number[]): void {
    this.#reportWritten?.(ids);
  }

  async uuidsOf(ids: number[]): Promise<string[]> {
    if (ids.length === 0) return [];

    return (await this.dependencies.reader.byIds(ids))
      .map((node) => node.uuid)
      .filter((uuid): uuid is string => uuid !== null);
  }

  /** The uuids of what a create or update command reported. */
  resultUuids(cliResult: CliResult): Promise<string[]> {
    return this.uuidsOf(resultIds(cliResult.json));
  }
}
