import type { GraphPort } from '../../../../core/src/contracts/graph-port.ts';
import { isPage } from '../../../../core/src/graph/graph-entities.ts';
import type { GNode, PropertyInfo } from '../../../../core/src/graph/graph-entities.ts';
import { conditionHolds, usesClock } from '../../../../core/src/jobs/condition/index.ts';
import type { ConditionBlock, ConditionView } from '../../../../core/src/jobs/condition/index.ts';
import type { CodeRule } from '../../../../core/src/jobs/trigger-rule.ts';
import { pageOf, triggerNote } from './job-triggers.ts';
import { MAX_WATCHED_NOTES, WATCH_MS } from './jobs-constants.ts';
import type { StoredJob, WatchedNote } from './types.ts';

/** Asks a job's own condition about notes. The code gets copies of their text and can only answer yes or no. */

type Reader = Pick<GraphPort<GNode, PropertyInfo>, 'byUuids' | 'childBlocks' | 'pageBlocks'>;
export type ConditionMoment = { reader: Reader; now: number; today: number };
type Subject = { node: GNode; page: GNode; changedAt: number };
/** A changed note. `isByUser` is false when the AI wrote it. */
export type ReportedNote = { node: GNode; isByUser: boolean };

function copyOf(node: GNode): ConditionBlock {
  const { title: text, tags, status, assignees } = triggerNote(node);
  const properties = node.properties.map(
    ({ info, values }) => [info.title.toLowerCase(), values.map((value) => value.text)] as const,
  );
  return { text, tags, status, assignees, properties: new Map(properties) };
}

async function viewOf(
  code: string,
  { node, page, changedAt }: Subject,
  moment: ConditionMoment,
): Promise<ConditionView> {
  const { reader, now, today } = moment;
  // A long page takes a while to read, so it is read only for code that names its blocks.
  const children = code.includes('children') ? await reader.childBlocks([node.id]) : [];
  const blocks = code.includes('blocks') ? await reader.pageBlocks(page.id) : [];
  const isJournal = page.journalDay !== null;
  return {
    note: {
      ...{ ...copyOf(node), isPage: isPage(node), createdAt: node.createdAt, changedAt },
      children: children.map(copyOf),
    },
    page: {
      ...{ ...copyOf(page), title: page.title, isJournal, isToday: page.journalDay === today, changedAt },
      blocks: blocks.map(copyOf),
    },
    now,
  };
}

/** The note the condition is about: the changed one, or its page. */
function keyOf({ per }: CodeRule, node: GNode): GNode {
  return per === 'page' ? pageOf(node) : node;
}

/** Remembers whether it holds now. True when it only became true. */
function becameTrue(stored: StoredJob, id: number, holds: boolean): boolean {
  const job = stored;
  const wasTrue = job.known.includes(id);
  if (holds !== wasTrue) job.known = holds ? [...job.known, id] : job.known.filter((known) => known !== id);

  return holds && !wasTrue;
}

/** Looks at one watched note, and gives the note to start on. */
async function look(
  stored: StoredJob,
  { rule, watched }: { rule: CodeRule; watched: WatchedNote },
  moment: ConditionMoment,
): Promise<string | null> {
  const job = stored;
  const [node] = await moment.reader.byUuids([watched.uuid]);
  const key = node && keyOf(rule, node);

  const drop = (): void => {
    job.watched = job.watched?.filter((other) => other !== watched) ?? [];
  };

  if (!node || !key?.uuid) {
    drop();
    return null;
  }

  const subject = { node, page: pageOf(node), changedAt: watched.changedAt };
  const holds = conditionHolds(rule.code, await viewOf(rule.code, subject, moment));
  const isOver = moment.now - watched.changedAt > WATCH_MS;
  if (holds || isOver || !usesClock(rule.code)) drop();

  return becameTrue(job, key.id, holds) ? key.uuid : null;
}

/** Notes that were changed. Gives those on which the job starts. Throws ConditionError when the code fails. */
export async function conditionChanged(
  stored: StoredJob,
  { rule, reported }: { rule: CodeRule; reported: readonly ReportedNote[] },
  moment: ConditionMoment,
): Promise<string[]> {
  const job = stored;
  const before = job.watched ?? [];
  const changed = new Map<string, WatchedNote>();

  for (const { node, isByUser } of reported) {
    const key = keyOf(rule, node).uuid;

    // Something the AI wrote never counts as the user's change, or a job would start itself again and again.
    if (key && node.uuid && isByUser) changed.set(key, { key, uuid: node.uuid, changedAt: moment.now });
    else if (key && node.uuid && !before.some((watched) => watched.key === key)) {
      await rememberSilently(job, { rule, node }, moment);
    }
  }

  job.watched = [...before.filter(({ key }) => !changed.has(key)), ...changed.values()].slice(-MAX_WATCHED_NOTES);
  return lookAt(job, { rule, notes: [...changed.values()] }, moment);
}

/** What the AI made true is remembered, so that the user's next edit there doesn't start the job for it. */
async function rememberSilently(
  job: StoredJob,
  { rule, node }: { rule: CodeRule; node: GNode },
  moment: ConditionMoment,
): Promise<void> {
  const subject = { node, page: pageOf(node), changedAt: moment.now };
  becameTrue(job, keyOf(rule, node).id, conditionHolds(rule.code, await viewOf(rule.code, subject, moment)));
}

/** Asks again about the notes that wait for their time. */
export function conditionLater(job: StoredJob, rule: CodeRule, moment: ConditionMoment): Promise<string[]> {
  return lookAt(job, { rule, notes: job.watched ?? [] }, moment);
}

async function lookAt(
  job: StoredJob,
  { rule, notes }: { rule: CodeRule; notes: readonly WatchedNote[] },
  moment: ConditionMoment,
): Promise<string[]> {
  const starting: string[] = [];

  for (const watched of notes) {
    const uuid = await look(job, { rule, watched }, moment);
    if (uuid) starting.push(uuid);
  }

  return starting;
}

/** Which notes of a page the condition holds for now, as if they had just been left alone. For the user to try it. */
export async function conditionMatches(
  rule: CodeRule,
  page: GNode,
  moment: ConditionMoment,
): Promise<{ checked: number; fits: GNode[] }> {
  const nodes = rule.per === 'page' ? [page] : await moment.reader.pageBlocks(page.id);
  const fits: GNode[] = [];

  for (const node of nodes) {
    const subject = { node, page, changedAt: node.updatedAt ?? moment.now };
    if (conditionHolds(rule.code, await viewOf(rule.code, subject, moment))) fits.push(node);
  }

  return { checked: nodes.length, fits };
}
