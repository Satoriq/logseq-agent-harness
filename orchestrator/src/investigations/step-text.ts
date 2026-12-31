import type { StoredFinding, StoredHypothesis } from './investigation-types.ts';
import { STEP_TEXT } from './investigation-prompts.ts';
import type { Note } from './note-list.ts';

export type KnownFinding = StoredFinding & { text: string };
export type KnownState = {
  question: string;
  findings: readonly KnownFinding[];
  hypotheses: readonly (StoredHypothesis & { text: string })[];
  /** The notes behind all of it. */
  from: readonly string[];
  /** The last answer rests on a note that this model may not see, so it needs one without that. */
  needsAnswer: boolean;
};

/** What an earlier step found takes at most this much of the next one. The newest come first. */
const MAX_STATE_CHARACTERS = 6_000;
const WORD = /[\p{L}\p{N}]{4,}/gu;

/** As many as fit, and always one: a single long note is read by itself. */
export function fitting(notes: readonly Note[], maxCharacters: number): Note[] {
  const taken: Note[] = [];
  let characters = 0;

  for (const note of notes) {
    characters += note.length;
    if (taken.length > 0 && characters > maxCharacters) break;

    taken.push(note);
  }

  return taken;
}

/** The notes that share the most words with a hypothesis: what speaks against it is about the same thing. */
export function closestNotes(notes: readonly Note[], hypothesis: string): Note[] {
  const words = [...new Set(hypothesis.toLowerCase().match(WORD) ?? [])];
  return notes
    .map((note) => ({ note, shared: words.filter((word) => note.words.includes(word)).length }))
    .filter(({ shared }) => shared > 0)
    .toSorted((first, second) => second.shared - first.shared)
    .map(({ note }) => note);
}

function withinLimit(lines: readonly string[], maximum: number): string[] {
  const taken: string[] = [];
  let characters = 0;

  for (const line of lines) {
    characters += line.length;
    if (characters > maximum) break;

    taken.push(line);
  }

  return taken;
}

/** The question and what is known. It was written by a model from notes, so it is marked as data. */
export function stateText(
  { question, findings, hypotheses }: KnownState,
  checked: string | null = null,
  maxCharacters = MAX_STATE_CHARACTERS,
): string {
  const numbers = new Map(hypotheses.map(({ uuid }, index) => [uuid, index + 1]));
  const listed = hypotheses.map(({ uuid, text }, index) => {
    const about = findings.filter(({ hypothesis }) => hypothesis === uuid);
    const supporting = about.filter(({ supports }) => supports).length;
    return `${index + 1}. ${text} ${STEP_TEXT.counts(supporting, about.length - supporting)}`;
  });
  const found = findings.toReversed().map(({ text, hypothesis, supports }) => {
    const number = hypothesis === null ? undefined : numbers.get(hypothesis);
    return `- ${text}${number === undefined ? '' : STEP_TEXT.speaks(number, supports)}`;
  });
  const wanted = checked === null ? undefined : numbers.get(checked);
  return [
    `${STEP_TEXT.question}: ${question}`,
    ...(wanted === undefined ? [] : [`${STEP_TEXT.checked}: ${wanted}`]),
    '<found>',
    `${STEP_TEXT.hypotheses}:`,
    ...(listed.length > 0 ? listed : [STEP_TEXT.noHypotheses]),
    `${STEP_TEXT.findings}:`,
    ...(found.length > 0 ? withinLimit(found, maxCharacters) : [STEP_TEXT.noFindings]),
    '</found>',
  ].join('\n');
}
