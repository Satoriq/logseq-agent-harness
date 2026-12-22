import { parseDay } from '../graph/graph-properties.ts';
import { formatDate } from '../graph/graph-entities.ts';
import type { GNode } from '../graph/graph-entities.ts';
import { blockLines, NOTHING_HIDDEN } from '../tools/block-text.ts';
import type { HiddenReferences } from '../tools/block-text.ts';
import type { OutlineItem } from '../tools/graph-read-rendering.ts';
import { titleOf } from '../tools/graph-read-rendering.ts';

/**
 * A decision, state, question or result as it stands in the notes: one line, with facts under it such as
 * "Why: …" or "From: 2026-03-03". Only the first line is needed. What isn't written stays unknown.
 */

export const RECORD_LABEL = {
  why: 'Why',
  assumes: 'Assumes',
  rejected: 'Rejected',
  result: 'Result',
  source: 'Source',
  appliesTo: 'Applies to',
  recorded: 'Recorded',
  decided: 'Decided',
  from: 'From',
  until: 'Until',
  review: 'Review',
  replaces: 'Replaces',
  corrects: 'Corrects',
  confirmed: 'Confirmed',
} as const;

export type RecordFact = keyof typeof RECORD_LABEL;
/** A local day as "YYYY-MM-DD", which also sorts by time. */
export type Day = string;

export type ProjectRecord = {
  node: GNode;
  /** The words of the line, as this reader may see them. */
  text: string;
  facts: Partial<Record<RecordFact, string[]>>;
  /** The day it became known: written in Logseq, or the day of the meeting or document it comes from. */
  recorded: Day;
  decided: Day | null;
  from: Day | null;
  until: Day | null;
  review: Day | null;
  /** The blocks this one takes the place of, and the ones it says were wrong. In lower case. */
  replaces: string[];
  corrects: string[];
  isConfirmed: boolean;
  /** The line was changed after the day it was written, so its words may be newer than its date. */
  editedOn: Day | null;
};

const FACT_LINE = /^([\p{L}][\p{L} ]{1,20}?)\s*::?\s*(.*)$/su;
const BLOCK_LINK = /\[\[([0-9a-f]{8}-[0-9a-f-]{27})\]\]/giu;
const LINK_MARKS = /\[\[|\]\]/gu;
const ORDINAL = /(\d)(?:st|nd|rd|th)\b/gu;
const DAY_NUMBERS = /\d{1,2}(?!\d)/gu;
const ISO_START = /^\d{4}-/u;
const HAS_YEAR = /\b\d{4}\b/u;
const EARLIEST = '0000-00-00';
const NOT_CONFIRMED = new Set(['no', 'false', 'not yet']);

const FACTS_BY_LABEL: ReadonlyMap<string, RecordFact> = new Map(
  (Object.entries(RECORD_LABEL) as [RecordFact, string][]).map(([fact, label]) => [label.toLowerCase(), fact]),
);

/** "2026-03-03", "Mar 3rd, 2026" or "3 March 2026". Null for anything that isn't a full date. */
export function readDay(text: string): Day | null {
  const plain = text.replace(LINK_MARKS, '').trim();
  const iso = parseDay(plain);
  if (iso !== null) return plain;
  if (ISO_START.test(plain) || !HAS_YEAR.test(plain)) return null;

  const time = Date.parse(plain.replace(ORDINAL, '$1'));
  if (Number.isNaN(time)) return null;

  // "Feb 30, 2026" would roll over to March: the day that was written has to be the day that came out.
  const written = plain.match(DAY_NUMBERS)?.map(Number) ?? [];
  return written.includes(new Date(time).getDate()) ? formatDate(time) : null;
}

/** The label and the value of a line such as "Why: it is cheaper". Null for an ordinary line. */
export function readFact(line: string): { fact: RecordFact; value: string } | null {
  const match = FACT_LINE.exec(line.trim());
  const fact = FACTS_BY_LABEL.get((match?.[1] ?? '').toLowerCase());
  return fact === undefined ? null : { fact, value: (match?.[2] ?? '').trim() };
}

/** Link targets come from the stored text: the title that is shown for them could name another block. */
function linkedBlocks(lines: readonly { fact: RecordFact; node: GNode }[], fact: RecordFact): string[] {
  return lines
    .filter((line) => line.fact === fact)
    .flatMap(({ node }) => [...node.title.matchAll(BLOCK_LINK)].map(([, uuid = '']) => uuid.toLowerCase()));
}

function propertyFacts(node: GNode): [RecordFact, string[]][] {
  return [...FACTS_BY_LABEL].flatMap(([label, fact]) => {
    const values = node.props.get(label);
    return values && values.length > 0 ? [[fact, [...values]] as [RecordFact, string[]]] : [];
  });
}

function dayFact(facts: ProjectRecord['facts'], fact: RecordFact): Day | null {
  return facts[fact]?.map(readDay).find((day) => day !== null) ?? null;
}

/** Whether a line, with what is under it, is a record that nobody has confirmed yet. */
export function isUnconfirmed(entry: readonly OutlineItem[]): boolean {
  return readRecord(entry, NOTHING_HIDDEN)?.isConfirmed === false;
}

/** Facts stand right under the line. Deeper lines and other words are details that a reader can open. */
export function readRecord([first, ...items]: readonly OutlineItem[], hidden: HiddenReferences): ProjectRecord | null {
  if (!first || first.node.title.trim() === '') return null;

  const { node, depth } = first;
  const lines = items
    .filter((item) => item.depth === depth + 1)
    .flatMap((item) => {
      const fact = readFact(titleOf(item.node, hidden));
      return fact ? [{ ...fact, node: item.node }] : [];
    });
  const facts: ProjectRecord['facts'] = Object.fromEntries(propertyFacts(node));
  for (const { fact, value } of lines) facts[fact] = [...(facts[fact] ?? []), value];

  const written = node.createdAt === null ? EARLIEST : formatDate(node.createdAt);
  const edited = node.updatedAt === null ? written : formatDate(node.updatedAt);
  return {
    node,
    text: blockLines(node, hidden).join(' '),
    facts,
    recorded: dayFact(facts, 'recorded') ?? written,
    decided: dayFact(facts, 'decided'),
    from: dayFact(facts, 'from'),
    until: dayFact(facts, 'until'),
    review: dayFact(facts, 'review'),
    replaces: linkedBlocks(lines, 'replaces'),
    corrects: linkedBlocks(lines, 'corrects'),
    isConfirmed: !facts.confirmed?.some((value) => NOT_CONFIRMED.has(value.toLowerCase())),
    editedOn: edited > written ? edited : null,
  };
}
