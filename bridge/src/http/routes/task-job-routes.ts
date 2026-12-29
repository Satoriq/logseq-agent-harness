import { HTTP_STATUS } from '../../../../core/src/contracts/http-status.ts';
import { TASK_JOB_ACTIONS } from '../../../../core/src/contracts/task-jobs.ts';
import { JobSettingsError } from '../../../../core/src/jobs/job-settings.ts';
import { JOB_ERROR } from '../../automation/jobs/jobs-constants.ts';
import type { TaskJobs } from '../../automation/jobs/task-jobs/index.ts';
import { badRequest, HttpError, notFound } from '../http-error.ts';
import { readJsonBody } from '../request-body.ts';
import { recordSettingChange, requireUuid } from './route-context.ts';
import type { RouteContext, Routes } from './route-context.ts';

/** The user's own tasks with the tag #job. Everything about one but its runs is changed in Logseq. */
export const TASK_JOB_ROUTES: Routes = {
  'GET job-tasks': async (context) => {
    context.reply(await requireTasks(context).list());
  },
  'POST job-tasks/:id/action': act,
  'POST job-task-rules': saveRules,
};

function requireTasks({ dependencies }: RouteContext): TaskJobs {
  if (!dependencies.taskJobs) throw notFound();

  return dependencies.taskJobs;
}

async function saveRules(context: RouteContext): Promise<void> {
  const tasks = requireTasks(context);

  try {
    await tasks.saveRules(await readJsonBody(context.request));
  } catch (error) {
    throw error instanceof JobSettingsError ? badRequest(error.message) : error;
  }

  recordSettingChange(context.dependencies, 'job_task_rules', 'saved');
  context.reply(await tasks.list());
}

async function act(context: RouteContext): Promise<void> {
  const tasks = requireTasks(context);
  const id = requireUuid(context, JOB_ERROR.unknown);
  const { action } = await readJsonBody(context.request);
  const known = TASK_JOB_ACTIONS.find((candidate) => candidate === action);
  if (!known) throw badRequest(`"action" must be one of ${TASK_JOB_ACTIONS.join(', ')}`);

  try {
    await tasks.act(id, known);
  } catch (error) {
    throw error instanceof JobSettingsError ? new HttpError(HTTP_STATUS.conflict, error.message) : error;
  }

  recordSettingChange(context.dependencies, 'job_task_action', known);
  context.reply(await tasks.list());
}
