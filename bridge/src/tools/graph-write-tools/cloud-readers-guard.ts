import { isOpenToCloud, withCloudReadersWarning } from '../../../../core/src/policy/cloud-readers.ts';
import { PROJECT_READERS_WARNING } from '../../../../core/src/projects/project-readers.ts';
import type { GNode } from '../../graph/graph-entities/index.ts';
import type { WriteCall } from './approval-flow.ts';
import type { InsertPosition } from './insert-place.ts';
import type { Prepared } from './types.ts';

/** They put words of the model into the graph. The other tools mark those for local models only, or write none. */
const TEXT_TOOLS: ReadonlySet<string> = new Set([
  'insert_blocks',
  'create_task',
  'start_plan',
  'create_page',
  'update_blocks',
  'update_page',
  'rename_page',
  'create_tag',
  'update_tag',
  'create_property',
  'update_property_schema',
]);
const BESIDE: InsertPosition = 'after';

/** Beside a block is not inside it: what counts there is the block or page above. */
async function placesOf({ targetUuids }: Prepared, { notes, toolArguments }: WriteCall): Promise<GNode[]> {
  const targets = await notes.reader.byUuids(targetUuids);
  return toolArguments.position === BESIDE ? targets.map((target) => target.parent ?? target) : targets;
}

/**
 * A local model may have read private notes, so the user is told when cloud models can read what it writes.
 * A place that isn't known, such as a new page, counts as open.
 */
export async function guardCloudReaders(prepared: Prepared, call: WriteCall): Promise<Prepared> {
  const { approval, isKeptLocal } = prepared;
  if (call.toolContext.locality !== 'local' || isKeptLocal || !TEXT_TOOLS.has(approval.tool)) return prepared;
  if (approval.warnings.includes(PROJECT_READERS_WARNING)) return prepared;

  const places = await placesOf(prepared, call);
  if (places.length > 0 && !isOpenToCloud(call.notes.policy, places)) return prepared;

  return { ...prepared, approval: withCloudReadersWarning(approval) };
}
