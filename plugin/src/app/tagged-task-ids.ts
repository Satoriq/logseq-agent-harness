import { JOB_TAG } from '../../../core/src/jobs/task-jobs.ts';

/** Ids only. The tag's name is ours, so no text of the user is in the query. */
const TAGGED_BLOCKS_QUERY = `[:find ?id :where
  [?tag :block/name "${JOB_TAG}"] [?block :block/tags ?tag] [?block :block/uuid ?uuid] [(str ?uuid) ?id]]`;

/** The blocks that have the tag #job now, by id. Asked of Logseq itself, so the Orchestrator need not read every edit. */
export async function taggedTaskIds(): Promise<ReadonlySet<string>> {
  const rows: unknown = await logseq.DB.datascriptQuery(TAGGED_BLOCKS_QUERY);
  const ids: unknown[] = Array.isArray(rows) ? rows.flat() : [];
  return new Set(ids.filter((id): id is string => typeof id === 'string').map((id) => id.toLowerCase()));
}
