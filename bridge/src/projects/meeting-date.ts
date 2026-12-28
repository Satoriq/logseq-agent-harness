import { parseDay } from '../../../core/src/graph/graph-properties.ts';
import { today } from '../../../core/src/projects/project-entries.ts';
import { readDay } from '../../../core/src/projects/project-records.ts';
import type { VisibleNotes } from '../tools/graph-write-tools/visible-notes.ts';

const DATE_HEADER = /^Meeting date:[ \t]*([^\r\n]+)(?:\r?\n|$)/iu;
const DATE_FACT = /^(?:meeting )?date:\s*(.+)$/iu;
const TITLE_DATE = /\((\d{4}-\d{2}-\d{2})\)$/u;
const SUMMARY = /^(?:#{1,6}\s+)?(?:\*\*)?summary(?: for agents)?[.:]?(?:\*\*)?$/imu;
const SUMMARY_BLOCK = /^- summary(?: for agents)?[.:]?$/imu;

type Context = { title: string; lines: { text: string }[] };
type MeetingDate = { date: string; journal?: string; body: string };

/** A date from the meeting context, never an arbitrary deadline mentioned in the discussion. */
export function datedBody(answer: string, { title, lines }: Context): MeetingDate {
  const header = DATE_HEADER.exec(answer);
  const inferred = (header?.[1] ?? '').trim();
  const imported = lines.map(({ text }) => DATE_FACT.exec(text)?.[1]).find(Boolean);
  const date =
    (parseDay(inferred) === null ? null : inferred) ??
    readDay(imported ?? '') ??
    readDay(TITLE_DATE.exec(title)?.[1] ?? '') ??
    today();
  return { date, body: answer.replace(DATE_HEADER, '').trim() };
}

/** Resolve only the journal UUID, after the model has finished. No journal content goes to the provider. */
export async function linkJournal(notes: VisibleNotes, meeting: MeetingDate): Promise<MeetingDate> {
  const day = parseDay(meeting.date);
  const page = day === null ? null : await notes.reader.journalByDay(day);
  return page?.uuid && notes.canSee(page) ? { ...meeting, journal: page.uuid } : meeting;
}

function dateLine({ date, journal }: MeetingDate): string {
  return journal ? `Meeting date: ${date} · [[${journal}]]` : `Meeting date: ${date}`;
}

/** Add the trusted reference only after sanitizing the model's outline. */
export function datedOutline(markdown: string, meeting: MeetingDate): string {
  const line = `  - ${dateLine(meeting)}`;
  return SUMMARY_BLOCK.test(markdown)
    ? markdown.replace(SUMMARY_BLOCK, (heading) => `${heading}\n${line}`)
    : `${markdown}\n- Summary for agents\n${line}`;
}

export function datedAnswer(meeting: MeetingDate): string {
  const { body } = meeting;
  const line = `- ${dateLine(meeting)}`;
  return SUMMARY.test(body)
    ? body.replace(SUMMARY, (heading) => `${heading}\n${line}`)
    : `${body}\n\n## Summary for agents\n${line}`;
}
