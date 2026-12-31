import type { ModelChoice } from '../../../../core/src/contracts/orchestrator-settings.ts';
import type { JobAction } from '../../../../core/src/contracts/scheduled-jobs.ts';
import { HTTP_STATUS } from '../../../../core/src/contracts/http-status.ts';
import { JobSettingsError } from '../../../../core/src/jobs/job-settings.ts';
import { MAX_TRIGGER_WORDS_CHARS } from '../../../../core/src/jobs/trigger-constants.ts';
import { triggerFromWords } from '../../../../core/src/jobs/trigger-prompt.ts';
import { parseTriggerRule } from '../../../../core/src/jobs/trigger-rule.ts';
import type { CodeRule } from '../../../../core/src/jobs/trigger-rule.ts';
import { isRecord, isUuid } from '../../../../core/src/shared/guards.ts';
import { MAX_ERROR_TEXT_CHARS } from '../../../../core/src/shared/text-limits.ts';
import { truncate } from '../../../../core/src/shared/text-format.ts';
import type { Jobs } from '../../automation/jobs/index.ts';
import { JOB_ERROR } from '../../automation/jobs/jobs-constants.ts';
import { pickModel } from '../../providers/provider-utils.ts';
import { badRequest, HttpError, notFound } from '../http-error.ts';
import { readJsonBody } from '../request-body.ts';
import { recordSettingChange, requireUuid } from './route-context.ts';
import type { RouteContext, Routes } from './route-context.ts';

type TriggerRequest = { words: string; choice: ModelChoice; current: CodeRule | undefined };

const ACTIONS: readonly JobAction[] = ['run', 'stop', 'pause', 'resume'];

/** Only the user sets up jobs. No model and no connected app has a tool for it. */
export const JOB_ROUTES: Routes = {
  'GET jobs': async (context) => {
    context.reply(await requireJobs(context).list());
  },
  'POST jobs': (context) =>
    changed(context, 'job_created', async (jobs) => {
      await jobs.create(await readJsonBody(context.request));
    }),
  'POST jobs/:id': (context) =>
    changed(context, 'job_changed', async (jobs, id) => {
      await jobs.update(id, await readJsonBody(context.request));
    }),
  'POST jobs/:id/prompt': (context) =>
    changed(context, 'job_changed', async (jobs, id) => {
      await jobs.editPrompt(id, (await readJsonBody(context.request)).text);
    }),
  'POST jobs/:id/delete': (context) => changed(context, 'job_deleted', (jobs, id) => jobs.remove(id)),
  'POST jobs/:id/action': (context) => changed(context, 'job_action', (jobs, id) => act(context, jobs, id)),
  'POST job-trigger': readTrigger,
  'POST job-condition': tryCondition,
};

function requireJobs({ dependencies }: RouteContext): Jobs {
  if (!dependencies.jobs) throw notFound();

  return dependencies.jobs;
}

/** Runs the change and answers with the list. What is wrong with a job is for the user to read. */
async function changed(
  context: RouteContext,
  tool: string,
  run: (jobs: Jobs, id: string) => Promise<void>,
): Promise<void> {
  const jobs = requireJobs(context);

  try {
    await run(jobs, context.resourceId === '' ? '' : requireUuid(context, JOB_ERROR.unknown));
  } catch (error) {
    throw error instanceof JobSettingsError ? new HttpError(HTTP_STATUS.conflict, error.message) : error;
  }

  recordSettingChange(context.dependencies, tool, 'saved');
  context.reply(await jobs.list());
}

async function act(context: RouteContext, jobs: Jobs, id: string): Promise<void> {
  const { action, note } = await readJsonBody(context.request);
  const known = ACTIONS.find((candidate) => candidate === action);
  if (!known) throw badRequest(`"action" must be one of ${ACTIONS.join(', ')}`);
  if (note !== undefined && (typeof note !== 'string' || !isUuid(note))) throw badRequest('"note" must be an id');

  await jobs.act(id, known, note?.toLowerCase());
}

/** The answer has text of notes, so it goes only to the user's own window. No model sees it. */
async function tryCondition(context: RouteContext): Promise<void> {
  const { rule, note } = await readJsonBody(context.request);
  if (typeof note !== 'string' || !isUuid(note)) throw badRequest('"note" must be an id');

  context.reply(await explained(requireJobs(context).tryCondition(rule, note.toLowerCase())));
}

/** Turns the user's sentence into a condition. It only fills in the form: the user reads it and saves. */
async function readTrigger({ request, dependencies, reply }: RouteContext): Promise<void> {
  const { words, choice, current } = readWords(await readJsonBody(request));
  const target = await pickModel(dependencies.turns.providers(), choice);
  const complete = target?.provider.complete?.bind(target.provider);
  if (!target || !complete) throw new HttpError(HTTP_STATUS.conflict, JOB_ERROR.words);

  reply(
    await explained(
      triggerFromWords({ sentence: words, current }, (systemPrompt, question) =>
        complete({ systemPrompt, question, model: target.model }),
      ),
    ),
  );
}

function readWords({ words, model, current }: Record<string, unknown>): TriggerRequest {
  if (typeof words !== 'string' || words.trim() === '' || words.length > MAX_TRIGGER_WORDS_CHARS) {
    throw badRequest(`"words" must have 1 to ${MAX_TRIGGER_WORDS_CHARS} characters`);
  }

  const { provider, model: name } = isRecord(model) ? model : {};
  if (typeof provider !== 'string' || typeof name !== 'string') throw badRequest('"model" must name a model');

  const rule = current === undefined ? null : parseTriggerRule(current);
  return { words, choice: { provider, model: name }, current: rule?.on === 'code' ? rule : undefined };
}

async function explained<Answer>(answer: Promise<Answer>): Promise<Answer> {
  return answer.catch((error: Error) => {
    throw new HttpError(HTTP_STATUS.badGateway, truncate(error.message, MAX_ERROR_TEXT_CHARS));
  });
}
