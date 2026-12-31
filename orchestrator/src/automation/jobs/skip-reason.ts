import { MS_PER_SECOND } from '../../../../core/src/shared/units.ts';
import type { GraphPort } from '../../../../core/src/contracts/graph-port.ts';
import { JOBS_PAGE } from '../../../../core/src/contracts/scheduled-jobs.ts';
import { isPage } from '../../../../core/src/graph/graph-entities.ts';
import type { GNode, PropertyInfo } from '../../../../core/src/graph/graph-entities.ts';
import { JOB_NOTE, MISSED_MS } from './jobs-constants.ts';
import type { StoredJob } from './types.ts';

type Moment = { due: number; now: number; today: number; reader: GraphPort<GNode, PropertyInfo> };

/** With more changed entries than this, one of them is a note. */
const MAX_CHECKED_ENTRIES = 200;

/** Logseq also keeps an entry for each change of a status. Those have no text and are on no page. */
function isNote(node: GNode): boolean {
  return node.title.trim() !== '' && (isPage(node) || node.pageId !== null);
}

/** Whether notes changed since the last run. The jobs' own page doesn't count: every run changes it. */
async function hasNewChanges({ lastEndedAt }: StoredJob, { reader }: Moment): Promise<boolean> {
  if (lastEndedAt === undefined) return true;

  const page = await reader.pageByTitle(JOBS_PAGE);
  const own = new Set(page ? [page.id, ...(await reader.pageBlocks(page.id)).map(({ id }) => id)] : []);
  const changed = (await reader.indexChangedPageIds(lastEndedAt)).filter((id) => !own.has(id));
  return changed.length > MAX_CHECKED_ENTRIES || (await reader.byIds(changed)).some(isNote);
}

/** Why a job that is due doesn't run, or null. */
export async function skipReason(job: StoredJob, moment: Moment): Promise<string | null> {
  const { today } = moment;

  if (missed(job, moment)) return JOB_NOTE.missed;

  if (job.maxPerDay !== 'unlimited' && job.today?.day === today && job.today.runs >= job.maxPerDay) {
    return JOB_NOTE.limit;
  }

  if (job.onlyAfterChanges && !(await hasNewChanges(job, moment))) return JOB_NOTE.unchanged;

  return null;
}

function missed(job: StoredJob, { now, due }: Moment) {
  return (
    !job.runsMissed && job.start.on !== 'change' && now - due > MISSED_MS + (job.checkEverySeconds ?? 0) * MS_PER_SECOND
  );
}
