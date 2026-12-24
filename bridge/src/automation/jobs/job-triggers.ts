import type { GraphPort } from '../../../../core/src/contracts/graph-port.ts';
import { JOBS_PAGE } from '../../../../core/src/contracts/scheduled-jobs.ts';
import type { JobStart } from '../../../../core/src/contracts/scheduled-jobs.ts';
import { chainOf, isPage } from '../../../../core/src/graph/graph-entities.ts';
import type { GNode, PropertyInfo } from '../../../../core/src/graph/graph-entities.ts';
import { isStateRule, matchesTrigger, startsAgainWithEachChange } from '../../../../core/src/jobs/trigger-rule.ts';
import type { SimpleRule, TriggerNote, TriggerRule } from '../../../../core/src/jobs/trigger-rule.ts';
import { MS_PER_MINUTE } from '../../../../core/src/shared/units.ts';
import { ASSIGNEE_IDENT } from '../../graph/graph-idents.ts';
import { statusToken } from '../../tools/graph-write-tools/block-edit.ts';
import { MAX_KNOWN_NOTES, SETTLE_MS } from './jobs-constants.ts';
import type { StoredJob } from './types.ts';

/** Which changed notes start a job. Code compares them with the rule; no model reads a note for this. */

const NOT_FOUND = /not.found|doesn't exist|unknown/iu;

type ChangeStart = Extract<JobStart, { on: 'change' }>;
type ChangedNotes = { nodes: readonly GNode[]; today: number };
type Reader = GraphPort<GNode, PropertyInfo>;
type Changed = {
  node: GNode;
  today: number;
  /** The AI wrote to this very note a moment ago. */
  isOwnChange: boolean;
  /** The note, or something above it, was written by the AI. */
  isByAi: boolean;
};

/** How long after a change the job starts: as long as the user said, or until the note seems finished. */
export function settleTime({ rule, waitMinutes }: ChangeStart): number {
  if (waitMinutes !== undefined) return waitMinutes * MS_PER_MINUTE;

  return startsAgainWithEachChange(rule) || rule.on === 'journal' ? SETTLE_MS.note : SETTLE_MS.state;
}

/** The waiting notes without those for which the rule stopped holding, such as a note whose tag is gone again. */
export function stillWaiting({ pending }: StoredJob, rule: SimpleRule, { nodes, today }: ChangedNotes): string[] {
  if (!isStateRule(rule)) return pending;

  const left = nodes.filter((node) => !matchesTrigger(rule, triggerNote(node), today)).map(({ uuid }) => uuid);
  return pending.filter((uuid) => !left.includes(uuid));
}

export function pageOf(node: GNode): GNode {
  return chainOf(node).at(-1) ?? node;
}

export function triggerNote(node: GNode): TriggerNote {
  const page = pageOf(node);
  const assignees = node.properties.filter(({ info }) => info.ident === ASSIGNEE_IDENT);
  return {
    title: node.title,
    tags: node.tags.map(({ title }) => title),
    status: node.status,
    page: page.title,
    journalDay: page.journalDay,
    assignees: assignees.flatMap(({ values }) => values.map(({ text }) => text)),
  };
}

/** Never a job's own page, and never a value block that Logseq keeps for a property. */
export function canTrigger(node: GNode): boolean {
  const isJobsPage = pageOf(node).title.toLowerCase() === JOBS_PAGE.toLowerCase();
  return node.uuid !== null && node.createdFromProperty === null && !isJobsPage;
}

/** A tag that no note has yet holds for nothing. Anything else that goes wrong is for the user to know. */
async function idsOrNone(read: Promise<number[]>): Promise<number[]> {
  return read.catch((error: Error) => (NOT_FOUND.test(error.message) ? [] : Promise.reject(error)));
}

async function tasksIn(reader: Reader, { status, tag }: { status: string; tag?: string }): Promise<number[]> {
  const tasks = await idsOrNone(reader.listTasks({ status: statusToken(status), limit: MAX_KNOWN_NOTES }));
  if (tag === undefined) return tasks;

  const tagged = new Set(await idsOrNone(reader.listNodes({ tags: tag, limit: MAX_KNOWN_NOTES })));
  return tasks.filter((id) => tagged.has(id));
}

/** Notes the rule holds for before the job exists. Without them, any later edit of one would start it. */
export async function knownNotes(rule: TriggerRule, reader: Reader, today: number): Promise<number[]> {
  switch (rule.on) {
    case 'tag':
      return idsOrNone(reader.listNodes({ tags: rule.tag, limit: MAX_KNOWN_NOTES }));
    case 'status':
      return tasksIn(reader, rule);
    case 'assigned': {
      const assigned = await reader.byIds(await reader.withProperty(ASSIGNEE_IDENT, MAX_KNOWN_NOTES));
      return assigned.filter((node) => matchesTrigger(rule, triggerNote(node), today)).map(({ id }) => id);
    }
    case 'journal': {
      const journal = await reader.journalByDay(today);
      const blocks = journal ? await reader.pageBlocks(journal.id) : [];
      return blocks.some(({ title }) => title.trim() !== '') ? [today] : [];
    }
    case 'page':
    case 'code':
      return [];
  }
}

type Compared = { rule: SimpleRule; isMatch: boolean; changed: Changed };

/** A state starts the job when it becomes true. It is remembered for every change, also the AI's own. */
function becameTrue(stored: StoredJob, isMatch: boolean, id: number): boolean {
  const job = stored;
  const wasKnown = job.known.includes(id);
  if (isMatch && !wasKnown) job.known = [...job.known, id];
  if (!isMatch && wasKnown) job.known = job.known.filter((known) => known !== id);

  return isMatch && !wasKnown;
}

/** Only the first writing of the day counts. The page of a new day is made empty. */
function isFirstToday(stored: StoredJob, { node, today }: Changed): boolean {
  const job = stored;
  if (isPage(node) || node.title.trim() === '' || job.known.includes(today)) return false;

  job.known = [today];
  return true;
}

function noteOfChange(job: StoredJob, { rule, isMatch, changed }: Compared): string | null {
  const { node, isOwnChange, isByAi } = changed;
  // Its own answers must not start it again.
  if (!isMatch || isOwnChange || isByAi) return null;
  if (rule.on === 'journal' && !isFirstToday(job, changed)) return null;

  return pageOf(node).uuid;
}

/** The note to run on, or null. It also remembers what holds now, so it is called for every change. */
export function startingNote(job: StoredJob, rule: SimpleRule, changed: Changed): string | null {
  const { node, today, isOwnChange } = changed;
  const isMatch = matchesTrigger(rule, triggerNote(node), today);
  if (!isStateRule(rule)) return noteOfChange(job, { rule, isMatch, changed });

  return becameTrue(job, isMatch, node.id) && !isOwnChange ? node.uuid : null;
}
