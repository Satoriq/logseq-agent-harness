import { isOnProjectPage, projectReaderWarnings } from '../../../../core/src/projects/project-readers.ts';
import type { WriteCall } from './approval-flow.ts';
import type { InsertPlace } from './insert-place.ts';
import type { Prepared } from './types.ts';

/** They change text of the user's that is there already. Marking that for local models only would hide it. */
const EDITS: ReadonlySet<string> = new Set(['update_blocks', 'update_page', 'rename_page']);

/** Whether a local model adds to a project's page, which goes with its messages to cloud models. */
export async function addsToProject(
  { notes, toolContext }: WriteCall,
  { targetUuids }: Pick<InsertPlace, 'targetUuids'>,
): Promise<boolean> {
  if (toolContext.locality !== 'local') return false;

  const [target] = await notes.reader.byUuids(targetUuids.slice(0, 1));
  return target === undefined || isOnProjectPage(notes.reader, target);
}

/** The user reads every edit that a local model makes where cloud models read, whatever the settings say. */
export async function guardProjectReaders(prepared: Prepared, { notes, toolContext }: WriteCall): Promise<Prepared> {
  const { approval, targetUuids } = prepared;
  if (toolContext.locality !== 'local' || !EDITS.has(approval.tool)) return prepared;

  const targets = await notes.reader.byUuids(targetUuids);
  const warnings = await projectReaderWarnings(notes, { notes: targets, locality: toolContext.locality });
  if (warnings.length === 0) return prepared;

  return { ...prepared, approval: { ...approval, alwaysAsk: true, warnings: [...warnings, ...approval.warnings] } };
}
