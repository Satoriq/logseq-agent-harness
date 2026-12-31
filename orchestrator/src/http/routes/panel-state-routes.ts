import { HTTP_STATUS } from '../../../../core/src/contracts/http-status.ts';
import { MAX_SHARED_LAYOUT_CHARS, parseSharedPreferences } from '../../../../core/src/contracts/panel-state.ts';
import type { PanelStateStore } from '../../configuration/panel-state/index.ts';
import { badRequest, HttpError, notFound } from '../http-error.ts';
import { readJsonBody } from '../request-body.ts';
import type { RouteContext, Routes } from './route-context.ts';

function requireStore({ dependencies }: RouteContext): PanelStateStore {
  if (!dependencies.panelState) throw notFound();

  return dependencies.panelState;
}

/**
 * `POST panel-state` with `layout` (the tab layout, from either panel) and/or `preferences` (the plugin's
 * chat preferences). Only the plugin may send preferences: they hold the approval rules.
 */
async function savePanelState(context: RouteContext): Promise<void> {
  const store = requireStore(context);
  const body = await readJsonBody(context.request);
  const { layout, preferences } = body;

  if (layout !== undefined && (typeof layout !== 'string' || layout.length > MAX_SHARED_LAYOUT_CHARS)) {
    throw badRequest(`"layout" must be a string of at most ${MAX_SHARED_LAYOUT_CHARS} characters`);
  }

  if (preferences !== undefined && context.scope !== 'plugin') {
    throw new HttpError(HTTP_STATUS.forbidden, 'only the plugin sets chat preferences');
  }

  if (preferences !== undefined) await store.savePreferences(parseSharedPreferences(preferences));

  if (typeof layout === 'string') await store.saveLayout(layout, context.scope === 'plugin' ? 'plugin' : 'app');

  context.reply(await store.read());
}

/** What the panel in Logseq and the one in the Logseq AI app share: tabs both ways, preferences one way. */
export const PANEL_STATE_ROUTES: Routes = {
  'GET panel-state': async (context) => context.reply(await requireStore(context).read()),
  'POST panel-state': savePanelState,
};
