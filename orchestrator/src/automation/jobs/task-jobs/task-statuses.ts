import type { GNode } from '../../../../../core/src/graph/graph-entities.ts';
import { log } from '../../../observability/orchestrator-logger/index.ts';
import { safeException } from '../../../observability/orchestrator-logger/graph-exception.ts';
import { statusToken } from '../../../tools/graph-write-tools/block-edit.ts';
import { GraphWriter } from '../../../tools/graph-write-tools/graph-writer.ts';
import type { WriteToolDeps } from '../../../tools/graph-write-tools/index.ts';

export type StatusWrite = {
  uuid: string;
  /** What the task has to say now. The user may have changed it since, and theirs stays. Left out: anything. */
  from?: readonly string[];
  to: string;
  graph: string;
};

/** Writes the status of the user's own tasks, and nothing else about them. */
export class TaskStatuses {
  readonly #writes: WriteToolDeps;

  constructor(writes: WriteToolDeps) {
    this.#writes = writes;
  }

  /** False when it stayed as it was. The run goes on without it, so a failure is only logged. */
  async write({ uuid, from, to, graph }: StatusWrite): Promise<boolean> {
    try {
      await this.#writes.ensureGraph();
      if (this.#writes.graph !== graph) return false;

      const [node] = await this.#writes.reader.byUuids([uuid]);
      if (!node || node.status === null || from?.includes(node.status) === false) return false;

      await GraphWriter.forOpenGraph(this.#writes).apply(['upsert', 'task'], { uuid, status: statusToken(to) });
      return true;
    } catch (error) {
      log.warn('could not set the status of a job task', safeException(error));
      return false;
    }
  }

  async writeAll(nodes: readonly GNode[], change: Omit<StatusWrite, 'uuid'>): Promise<void> {
    for (const { uuid } of nodes) if (uuid) await this.write({ ...change, uuid });
  }
}
