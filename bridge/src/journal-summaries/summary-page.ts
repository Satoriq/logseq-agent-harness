import { JOURNAL_SUMMARIES_PAGE } from '../../../core/src/contracts/journal-summaries.ts';
import type { GNode } from '../../../core/src/graph/graph-entities.ts';
import { withNumberedSources, withoutNumberedSources } from '../../../core/src/graph/numbered-sources.ts';
import { inertLine } from '../../../core/src/import/import-outline.ts';
import { periodKeyOf } from '../../../core/src/journal/journal-periods.ts';
import type { Period } from '../../../core/src/journal/journal-periods.ts';
import type { WriteCall } from '../tools/graph-write-tools/approval-flow.ts';
import { accessOptions } from '../tools/graph-write-tools/graph-tags.ts';
import { fingerprint } from '../tools/graph-write-tools/import-ledger.ts';
import { insertOutline } from '../tools/graph-write-tools/outline-insert.ts';

/**
 * The summaries in the graph, newest first: a block for each month, with the month in short and a block for each week.
 * Model text goes in as plain words, followed by numbered links to the notes it comes from.
 */

const MONTH_IN_SHORT = 'The month in short';

export type SourcedPoint = { text: string; sources: readonly string[] };

export async function linesUnder({ notes }: WriteCall, block: string): Promise<GNode[]> {
  const [node] = await notes.reader.byUuids([block]);
  return node ? notes.reader.childBlocks([node.id]) : [];
}

/** Without the sources: Logseq shows their text in the links, so a change there is no change of the summary. */
export function writtenFingerprint(lines: readonly GNode[]): string {
  return fingerprint(JSON.stringify(lines.map(({ title }) => withoutNumberedSources(title)).toSorted()));
}

export async function summariesPage({ writer, notes }: WriteCall): Promise<string> {
  const known = await notes.reader.pageByTitle(JOURNAL_SUMMARIES_PAGE);
  if (known?.uuid) return known.uuid;

  const made = await writer.apply(['upsert', 'page'], { page: JOURNAL_SUMMARIES_PAGE });
  const [uuid] = await writer.resultUuids(made);
  if (!uuid) throw new Error(`the page "${JOURNAL_SUMMARIES_PAGE}" could not be made`);

  return uuid;
}

/** After the next later period, or first when there is none. */
function placeIn(parent: string, siblings: readonly GNode[], key: string): Record<string, string> {
  const later = siblings.flatMap(({ uuid, title }) => {
    const period = periodKeyOf(title);
    return uuid !== null && period !== null && period.key > key ? [{ uuid, key: period.key }] : [];
  });
  const [closest] = later.toSorted((first, second) => (first.key < second.key ? -1 : 1));
  return closest ? { 'target-uuid': closest.uuid, pos: 'sibling' } : { 'target-uuid': parent, pos: 'first-child' };
}

async function monthBlock(call: WriteCall, month: Period): Promise<{ uuid: string; under: GNode[] }> {
  const page = await summariesPage(call);
  const months = await linesUnder(call, page);
  const known = months.find(({ title }) => periodKeyOf(title)?.key === month.key)?.uuid;
  if (known) return { uuid: known, under: await linesUnder(call, known) };

  const [uuid] = await insertOutline(call, `- ${month.title}`, placeIn(page, months, month.key));
  if (!uuid) throw new Error(`the month "${month.title}" could not be written`);

  return { uuid, under: [] };
}

/** A month under which nothing is left. The page itself stays, because the user may link to it. */
export async function removeEmptyMonths(call: WriteCall): Promise<void> {
  const page = await call.notes.reader.pageByTitle(JOURNAL_SUMMARIES_PAGE);
  const months = page ? await call.notes.reader.childBlocks([page.id]) : [];

  for (const { uuid, title } of months) {
    if (uuid === null || periodKeyOf(title) === null || (await linesUnder(call, uuid)).length > 0) continue;

    await call.writer.apply(['remove', 'block'], { uuid });
  }
}

export type SummaryBlock = {
  period: Period;
  month: Period;
  points: readonly SourcedPoint[];
  /** The block this one takes the place of. */
  replaces: string | null;
};

/** Gives the id of the new block. The old one goes last, so that a failure never leaves the period without any. */
export async function writeSummary(call: WriteCall, summary: SummaryBlock): Promise<string> {
  const { period, month, points, replaces } = summary;
  const { uuid: monthUuid, under } = await monthBlock(call, month);
  const isWeek = period.level === 'week';
  const place = isWeek ? placeIn(monthUuid, under, period.key) : { 'target-uuid': monthUuid, pos: 'first-child' };
  const lines = [
    `- ${isWeek ? period.title : MONTH_IN_SHORT}`,
    ...points.map(({ text, sources }) => `  - ${withNumberedSources(inertLine(text), sources)}`),
  ];
  const [uuid] = await insertOutline(call, lines.join('\n'), { ...place, ...(await accessOptions(call)) });
  if (!uuid) throw new Error(`the summary of "${period.title}" could not be written`);

  if (replaces !== null) await call.writer.apply(['remove', 'block'], { uuid: replaces });

  return uuid.toLowerCase();
}
