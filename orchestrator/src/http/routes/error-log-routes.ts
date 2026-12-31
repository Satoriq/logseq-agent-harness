import { MAX_PANEL_ERRORS, readPanelError } from '../../../../core/src/contracts/panel-errors.ts';
import { recentErrors, recordPanelErrors } from '../../observability/orchestrator-logger/index.ts';
import { badRequest } from '../http-error.ts';
import { readJsonBody } from '../request-body.ts';
import type { Routes } from './route-context.ts';

/** Errors.md, for the report a user copies out of the panel, and the panel's own errors on their way into it. */
export const ERROR_LOG_ROUTES: Routes = {
  'GET error-log': async ({ reply }) => reply({ log: await recentErrors() }),
  'POST error-log': async ({ request, reply }) => {
    const { errors } = await readJsonBody(request);

    if (!Array.isArray(errors) || errors.length > MAX_PANEL_ERRORS) {
      throw badRequest(`"errors" must be a list of at most ${MAX_PANEL_ERRORS}`);
    }

    recordPanelErrors(errors.map(readPanelError).filter((error) => error !== null));
    reply({ ok: true });
  },
};
