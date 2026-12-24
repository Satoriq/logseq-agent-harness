import { JOB_PROBLEM } from '../../../../core/src/jobs/job-constants.ts';
import { JobSettingsError, parseJobSettings } from '../../../../core/src/jobs/job-settings.ts';
import type { JobSettings } from '../../../../core/src/contracts/scheduled-jobs.ts';
import { pickModel } from '../../providers/provider-utils.ts';
import { JOB_ERROR } from './jobs-constants.ts';
import type { JobDependencies } from './types.ts';

/** The settings from the panel, checked against what is there: the model, its effort and the page. */
export async function checkedSettings(
  value: unknown,
  { turns, reader }: Pick<JobDependencies, 'turns' | 'reader'>,
): Promise<JobSettings> {
  const settings = parseJobSettings(value);
  const { model, effort, source } = settings;
  const target = await pickModel(turns.providers(), model);
  const info = (await target?.provider.models())?.find(({ id }) => id === model.model);
  if (!target || !info) throw new JobSettingsError(JOB_PROBLEM.model);
  if (!info.efforts.includes(effort)) throw new JobSettingsError(JOB_ERROR.effort);

  if (source.from === 'page' && !(await reader.pageByTitle(source.title))) {
    throw new JobSettingsError(JOB_ERROR.page(source.title));
  }

  return settings;
}
