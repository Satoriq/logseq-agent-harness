import type { Day, ProjectRecord } from './project-records.ts';

/**
 * Which records hold on a day. Three questions, one function:
 * - now: `on` and `knownBy` are today;
 * - "what did I believe then?": both are that day, so later records don't count;
 * - "what was true then, as known today?": `on` is that day, `knownBy` is today.
 *
 * A record that replaces another ends it from its own start on: the old one stays true for its time. A record
 * that corrects another says the old one was wrong all along, and also stands where the old one was replaced.
 * One that nobody has confirmed yet does neither: the AI may have saved it without a card, and it must not push
 * out what the user decided.
 */

export type RecordQuestion = { on: Day; knownBy: Day };
export type RecordAnswer = {
  inForce: ProjectRecord[];
  /** Held earlier and ended by that day. */
  ended: { record: ProjectRecord; end: Day; by: ProjectRecord | null }[];
  /** Records of that time which a later one says were wrong. Told apart, never mixed into the answer. */
  correctedLater: { record: ProjectRecord; by: ProjectRecord }[];
  /** Records that were already known to be wrong. */
  wrong: ProjectRecord[];
};

const NEVER = '9999-99-99';

export function startOf({ from, decided, recorded }: ProjectRecord): Day {
  return from ?? decided ?? recorded;
}

function keyOf({ node }: ProjectRecord): string {
  return node.uuid?.toLowerCase() ?? String(node.id);
}

/** One reading of the records, with the links between them. */
class Timeline {
  readonly #known: readonly ProjectRecord[];
  readonly #byKey: ReadonlyMap<string, ProjectRecord>;

  constructor(records: readonly ProjectRecord[], knownBy: Day) {
    this.#known = records.filter(({ recorded }) => recorded <= knownBy);
    this.#byKey = new Map(this.#known.map((record) => [keyOf(record), record]));
  }

  /** The newest record that says this one was wrong. */
  correctionOf(record: ProjectRecord): ProjectRecord | null {
    const key = keyOf(record);
    const corrections = this.#known.filter(
      (other) => other !== record && other.isConfirmed && other.corrects.includes(key),
    );
    return corrections.sort((first, second) => second.recorded.localeCompare(first.recorded))[0] ?? null;
  }

  get known(): readonly ProjectRecord[] {
    return this.#known;
  }

  /** The day another record took over, or the day it was said to end. `until` is the last day it holds. */
  endOf(record: ProjectRecord): { day: Day; by: ProjectRecord | null; isLastDay: boolean } {
    const versions = this.#versionsOf(record);
    const by =
      this.#known
        .filter((other) => other.isConfirmed && !versions.has(keyOf(other)) && this.correctionOf(other) === null)
        .filter((other) => other.replaces.some((key) => versions.has(key)))
        .sort((first, second) => startOf(first).localeCompare(startOf(second)))[0] ?? null;
    const replacedOn = by ? startOf(by) : NEVER;
    const { until } = record;
    return until !== null && until < replacedOn
      ? { day: until, by: null, isLastDay: true }
      : { day: replacedOn, by, isLastDay: false };
  }

  /** The record and every one it corrects: what replaced the wrong one replaces the right one too. */
  #versionsOf(record: ProjectRecord): Set<string> {
    const versions = new Set([keyOf(record)]);

    for (const key of versions) {
      for (const corrected of this.#byKey.get(key)?.corrects ?? []) versions.add(corrected);
    }

    return versions;
  }
}

export function recordsOn(records: readonly ProjectRecord[], { on, knownBy }: RecordQuestion): RecordAnswer {
  const timeline = new Timeline(records, knownBy);
  const everything = new Timeline(records, NEVER);
  const answer: RecordAnswer = { inForce: [], ended: [], correctedLater: [], wrong: [] };

  for (const record of timeline.known) {
    if (timeline.correctionOf(record)) {
      answer.wrong.push(record);
      continue;
    }

    if (startOf(record) > on) continue;

    const end = timeline.endOf(record);
    const holds = end.isLastDay ? on <= end.day : on < end.day;
    if (holds) answer.inForce.push(record);
    else answer.ended.push({ record, end: end.day, by: end.by });

    const by = everything.correctionOf(record);
    if (by) answer.correctedLater.push({ record, by });
  }

  return answer;
}

/** The current state is one thing at a time: the newest line that had started by then. */
export function stateOn(records: readonly ProjectRecord[], question: RecordQuestion): ProjectRecord | null {
  const { inForce } = recordsOn(records, question);
  return (
    [...inForce].sort(
      (first, second) => startOf(second).localeCompare(startOf(first)) || second.recorded.localeCompare(first.recorded),
    )[0] ?? null
  );
}
