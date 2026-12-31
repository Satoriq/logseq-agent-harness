import { STATUS_IDENT } from '../../graph/graph-idents.ts';
import type { WriteCall } from './approval-flow.ts';
import { statusOperations } from './block-batch.ts';
import { statusToken } from './block-edit.ts';

/** `status`: its name in Logseq, e.g. "In Review". */
export type NewTaskStatus = { uuid: string; status: string };

async function writeAsBatch({ writer, notes }: WriteCall, tasks: readonly NewTaskStatus[]): Promise<boolean> {
  const property = (await notes.reader.properties()).get(STATUS_IDENT);
  const operations = tasks.map(({ uuid, status }) => statusOperations(uuid, { title: status }, property));
  const known = operations.filter((operation) => operation !== null);
  if (!writer.canBatch || known.length !== tasks.length) return false;
  if ((await writer.applyBatch({ guards: [], operations: known.flat() })) !== 'accepted') return false;

  const live = await notes.reader.byUuids(tasks.map(({ uuid }) => uuid));
  return tasks.every(({ uuid, status }) =>
    live.some((node) => node.uuid?.toLowerCase() === uuid && node.status === status),
  );
}

/** Makes blocks that were just added into tasks. */
export async function makeTasks(call: WriteCall, tasks: readonly NewTaskStatus[]): Promise<void> {
  if (await writeAsBatch(call, tasks)) return;

  for (const { uuid, status } of tasks) {
    await call.writer.apply(
      ['upsert', 'task'],
      { uuid, status: statusToken(status) },
      'added as blocks, but making them tasks failed: ',
    );
  }
}
