import {
  MAX_INVESTIGATION_QUESTION_CHARACTERS,
  MAX_INVESTIGATION_WORDS_CHARACTERS,
} from '../../../../core/src/contracts/investigations.ts';
import type { InvestigationRequest } from '../../../../core/src/contracts/investigations.ts';
import type { InvestigationRunner } from '../../investigations/investigation-runner.ts';
import { badRequest, notFound } from '../http-error.ts';
import { readJsonBody } from '../request-body.ts';
import { explained, readChoice } from './explained.ts';
import { requireUuid } from './route-context.ts';
import type { RouteContext, Routes } from './route-context.ts';

const NO_PROJECT = 'This project is not in the graph that the Orchestrator has open.';
const NO_INVESTIGATION = 'This investigation is not known any more.';

/** The panel starts, stops and continues investigations. A model or an app has tools for it, behind a card. */
export const INVESTIGATION_ROUTES: Routes = {
  'GET investigations/:id': async (context) => {
    const project = requireUuid(context, NO_PROJECT);
    context.reply({ investigations: await requireRunner(context).list(project) });
  },
  'POST investigations/:id': (context) => explained(() => startOne(context)),
  'POST investigation/:id': (context) => explained(() => changeOne(context)),
};

function requireRunner({ dependencies }: RouteContext): InvestigationRunner {
  if (!dependencies.investigator) throw notFound();

  return dependencies.investigator;
}

async function startOne(context: RouteContext): Promise<void> {
  const project = requireUuid(context, NO_PROJECT);
  const runner = requireRunner(context);
  const body = await readJsonBody(context.request);
  const request = readRequest(body);
  context.reply(
    body.apply === true ? { uuid: await runner.start(project, request) } : await runner.estimate(project, request),
  );
}

async function changeOne(context: RouteContext): Promise<void> {
  const uuid = requireUuid(context, NO_INVESTIGATION);
  const runner = requireRunner(context);
  const body = await readJsonBody(context.request);

  if (body.action === 'continue') await runner.resume(uuid, readChoice(body.choice), readMaximum(body.maxNotes));
  else if (body.action !== 'stop') throw badRequest('"action" must be stop or continue');
  else if (runner.isRunning(uuid)) await runner.stop();

  context.reply({ ok: true });
}

function readMaximum(value: unknown): number | undefined {
  if (value === undefined) return undefined;

  if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < 1) {
    throw badRequest('"maxNotes" must be a whole number');
  }

  return value;
}

function readRequest({ question, scope, words = '', choice, maxNotes }: Record<string, unknown>): InvestigationRequest {
  if (
    typeof question !== 'string' ||
    question.trim() === '' ||
    question.length > MAX_INVESTIGATION_QUESTION_CHARACTERS
  ) {
    throw badRequest(`"question" must have 1 to ${MAX_INVESTIGATION_QUESTION_CHARACTERS} characters`);
  }

  if (scope !== 'project' && scope !== 'graph') throw badRequest('"scope" must be project or graph');

  if (typeof words !== 'string' || words.length > MAX_INVESTIGATION_WORDS_CHARACTERS) {
    throw badRequest(`"words" must have at most ${MAX_INVESTIGATION_WORDS_CHARACTERS} characters`);
  }

  const maximum = readMaximum(maxNotes);
  return {
    question,
    scope,
    words,
    choice: readChoice(choice),
    ...(maximum === undefined ? {} : { maxNotes: maximum }),
  };
}
