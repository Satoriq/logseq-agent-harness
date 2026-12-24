import { PIN_ACTIONS } from '../../../../core/src/contracts/pinned-answers.ts';
import { isUuid } from '../../../../core/src/shared/guards.ts';
import type { PinnedAnswers } from '../../pinned-answers/index.ts';
import { PIN_ERROR } from '../../pinned-answers/index.ts';
import { badRequest, notFound } from '../http-error.ts';
import { readJsonBody } from '../request-body.ts';
import { explained } from './explained.ts';
import { requireUuid } from './route-context.ts';
import type { RouteContext, Routes } from './route-context.ts';

/** Only the user pins answers. No model and no connected app has a tool for it. */
export const PINNED_ROUTES: Routes = {
  'GET pins': (context) => explained(() => list(context)),
  'POST pins': (context) =>
    explained(async () => {
      const { chatId, messageId } = await readJsonBody(context.request);
      if (typeof chatId !== 'string' || !isUuid(chatId)) throw badRequest('"chatId" must be an id');
      if (typeof messageId !== 'string' || !isUuid(messageId)) throw badRequest('"messageId" must be an id');

      await requirePins(context).pin(chatId, messageId);
      await list(context);
    }),
  'POST pins/:id': (context) =>
    explained(async () => {
      const id = requireUuid(context, PIN_ERROR.unknown);
      const { action } = await readJsonBody(context.request);
      const known = PIN_ACTIONS.find((candidate) => candidate === action);
      if (!known) throw badRequest(`"action" must be one of ${PIN_ACTIONS.join(', ')}`);

      await requirePins(context).act(id, known);
      await list(context);
    }),
};

function requirePins({ dependencies }: RouteContext): PinnedAnswers {
  if (!dependencies.pins) throw notFound();

  return dependencies.pins;
}

async function list(context: RouteContext): Promise<void> {
  context.reply({ pins: await requirePins(context).list() });
}
