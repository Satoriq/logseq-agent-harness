import { omitUndefined } from '../../../../core/src/shared/objects.ts';
import type { Locality } from '../../policy/privacy-policy/index.ts';
import type { WriteCall } from './approval-flow.ts';
import { GraphWriter } from './graph-writer.ts';
import type { WriteToolDeps } from './types.ts';
import { VisibleNotes } from './visible-notes.ts';

/** For something the user started in the panel. `locality` is that of the model which writes, if there is one. */
export async function userCall(
  dependencies: WriteToolDeps,
  { project, locality = 'local' }: { project?: string; locality?: Locality },
): Promise<WriteCall> {
  await dependencies.ensureGraph();
  return {
    ...{ toolArguments: {}, aiTag: null },
    toolContext: { locality, ...omitUndefined({ homeProject: project }) },
    writer: GraphWriter.forOpenGraph(dependencies),
    notes: new VisibleNotes(dependencies, locality),
  };
}
