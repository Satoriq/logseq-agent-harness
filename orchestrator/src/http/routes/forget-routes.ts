import { isStringArray } from '../../../../core/src/shared/guards.ts';
import type { NoteForgetter } from '../../memory/forget-note.ts';
import { badRequest, notFound } from '../http-error.ts';
import { readJsonBody } from '../request-body.ts';
import { requireUuid } from './route-context.ts';
import type { RouteContext, Routes } from './route-context.ts';

const NO_BLOCK = 'This block is not in the graph that the Orchestrator has open.';
const CHANGED = 'The block could not be removed. Check that changes are allowed for this graph under Privacy rules.';
const MAX_COPIES = 500;

/** The user forgets one note. Only the panel's own token reaches these, never a model or an app. */
export const FORGET_ROUTES: Routes = {
  'GET forget/:id': async (context) => {
    const uuid = requireUuid(context, NO_BLOCK);
    const preview = await requireForgetter(context).preview(uuid);
    if (!preview) throw notFound(NO_BLOCK);

    context.reply(preview);
  },
  'POST forget/:id': async (context) => {
    const uuid = requireUuid(context, NO_BLOCK);
    const { copies = [] } = await readJsonBody(context.request);
    if (!isStringArray(copies) || copies.length > MAX_COPIES) throw badRequest('"copies" must be a list of ids');

    const forgetter = requireForgetter(context);
    const isDone = await forgetter.forget(uuid, copies).catch(() => {
      throw badRequest(CHANGED);
    });
    if (!isDone) throw notFound(NO_BLOCK);

    context.reply({ ok: true });
  },
};

function requireForgetter({ dependencies }: RouteContext): NoteForgetter {
  if (!dependencies.forgetter) throw notFound();

  return dependencies.forgetter;
}
