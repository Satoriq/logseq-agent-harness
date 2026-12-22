import { isProjectHeading, PROJECT_HEADING } from '../contracts/projects.ts';
import { NOTHING_HIDDEN, blockName, outlineText } from '../tools/block-text.ts';
import type { HiddenReferences } from '../tools/block-text.ts';
import { nodeIdTag } from '../tools/graph-read-rendering.ts';
import type { ProjectSection } from './project-brief.ts';
import { TIMELINE_TEXT } from './project-constants.ts';
import { recordsOn, startOf, stateOn } from './project-decisions.ts';
import type { RecordAnswer, RecordQuestion } from './project-decisions.ts';
import { entriesOf, recordsOf } from './project-entries.ts';
import type { Entry } from './project-entries.ts';
import type { Day, ProjectRecord } from './project-records.ts';

/**
 * What a project page says about one day, twice: as it was known that day, and as it is known today. Both stand
 * in the answer, so a model can't pass one off as the other.
 */

type History = { decisions: readonly Entry[]; states: readonly Entry[] };

function under(sections: readonly ProjectSection[], heading: string): Entry[] {
  return sections
    .filter(({ block }) => isProjectHeading(blockName(block, NOTHING_HIDDEN), heading))
    .flatMap(({ items }) => entriesOf(items));
}

export function historyOf(sections: readonly ProjectSection[]): History {
  return {
    decisions: under(sections, PROJECT_HEADING.decisions),
    states: under(sections, PROJECT_HEADING.currentState),
  };
}

/** Writes the answer for one model, from records whose text it may see. */
class TimelineWriter {
  readonly #entries: ReadonlyMap<number, Entry>;
  readonly #hidden: HiddenReferences;

  constructor(entries: readonly Entry[], hidden: HiddenReferences) {
    this.#entries = new Map(entries.flatMap((entry) => (entry[0] ? [[entry[0].node.id, entry]] : [])));
    this.#hidden = hidden;
  }

  /** The line, when it applies and was written, and everything under it. */
  entry(record: ProjectRecord, note = ''): string {
    const [first, ...details] = this.#entries.get(record.node.id) ?? [];
    if (!first) return '';

    const dates = TIMELINE_TEXT.dates(startOf(record), record.recorded, record.editedOn);
    const doubt = record.isConfirmed ? '' : TIMELINE_TEXT.unconfirmed;
    return [
      `${outlineText(first, this.#hidden)}${dates}${doubt}${note}${nodeIdTag(record.node)}`,
      ...details.map((item) => outlineText(item, this.#hidden)),
    ].join('\n');
  }

  list(heading: string, lines: readonly string[], nothing?: string): string[] {
    if (lines.length === 0 && nothing === undefined) return [];

    return [`### ${heading}`, ...(lines.length > 0 ? lines : [nothing ?? ''])];
  }

  answer(state: ProjectRecord | null, { inForce, ended, correctedLater }: RecordAnswer): string {
    const link = (record: ProjectRecord): string => record.node.uuid ?? '';
    return [
      ...this.list(PROJECT_HEADING.currentState, state ? [this.entry(state)] : [], TIMELINE_TEXT.nothingKnown),
      ...this.list(
        TIMELINE_TEXT.inForce,
        inForce.map((record) => this.entry(record)),
        TIMELINE_TEXT.nothingKnown,
      ),
      ...this.list(
        TIMELINE_TEXT.ended,
        ended.map(({ record, end, by }) => this.entry(record, TIMELINE_TEXT.endedOn(end, by ? link(by) : null))),
      ),
      ...this.list(
        TIMELINE_TEXT.corrected,
        correctedLater.map(({ record, by }) => TIMELINE_TEXT.correction(link(record), by.recorded, this.entry(by))),
      ),
    ].join('\n');
  }
}

/** `hidden` covers the notes of `history`. */
export function timelineText(
  { decisions, states }: History,
  { day, today, hidden }: { day: Day; today: Day; hidden: HiddenReferences },
): string {
  const writer = new TimelineWriter([...decisions, ...states], hidden);
  const records = { decisions: recordsOf(decisions), states: recordsOf(states) };
  const answer = (question: RecordQuestion): string =>
    writer.answer(stateOn(records.states, question), recordsOn(records.decisions, question));
  return [
    TIMELINE_TEXT.knownThen(day),
    answer({ on: day, knownBy: day }),
    '',
    TIMELINE_TEXT.knownToday(day),
    answer({ on: day, knownBy: today }),
    '',
    TIMELINE_TEXT.note,
  ].join('\n');
}
