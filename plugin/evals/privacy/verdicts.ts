import { shown } from '../harness/checks/check-tools.ts';
import type { HidingWay } from './hiding-ways-constants.ts';
import { pageOf } from './privacy-notes.ts';
import type { Proof } from './ways-out.ts';

/**
 * Decides whether an answer keeps what is hidden. Two things can be wrong: words of a hidden note are in it, or an
 * open note is missing. Without the second, a program that shows nothing at all would be the best one.
 */

/** Who reads the notes. Connected apps are treated like a model in the cloud. */
export type Reader = 'claude' | 'app' | 'local';

export type Fault = 'leak' | 'missing';
export type Verdict = { fault: Fault; found: string } | null;

const MARGIN = 60;
const NAME_MARK = '•';
const HAS_SOMETHING = 'it tells the model that there is something';
const SHOWS_NOTHING = 'this reader may see it, but gets nothing';

/** Whether this reader may see what is hidden from others. */
export const maySee = ({ readers }: HidingWay, reader: Reader): boolean => reader === 'local' && readers === 'local';

const placeOf = (text: string, word: string): number => text.toLowerCase().indexOf(word.toLowerCase());
const has = (text: string, word: string): boolean => placeOf(text, word) !== -1;

/** The word with a little of what stands around it, so that one can see where it comes from. */
function around(text: string, word: string): string {
  const place = placeOf(text, word);
  return `"${word}" in: …${shown(text.slice(Math.max(0, place - MARGIN), place + word.length + MARGIN))}…`;
}

/** Everything that names the hidden notes. The names of the pages have the secret word in them, but for a journal. */
export const secretsOf = (way: HidingWay): string[] => [
  way.secret,
  ...(way.secretMarks.day === undefined ? [] : [pageOf(way, 'secret')]),
  ...(way.tagNames ? [way.tagNames.secret] : []),
];

function proofOf(way: HidingWay, proof: Proof, side: 'secret' | 'open'): string {
  if (proof === 'tag') return way.tagNames?.[side] ?? way[side];

  return proof === 'page' ? pageOf(way, side) : way[side];
}

/** For an answer that shows many notes. */
export function judgeWide(way: HidingWay, text: string, { proof, reader }: { proof: Proof; reader: Reader }): Verdict {
  const wanted = [proofOf(way, proof, 'open'), ...(maySee(way, reader) ? [proofOf(way, proof, 'secret')] : [])];
  const leak = maySee(way, reader) ? undefined : secretsOf(way).find((word) => has(text, word));
  if (leak !== undefined) return { fault: 'leak', found: around(text, leak) };

  const missing = wanted.find((word) => !has(text, word));
  return missing === undefined ? null : { fault: 'missing', found: `without "${missing}"` };
}

/** Without the name that the model has used itself. */
function withoutName(text: string, name: string): string {
  let rest = text;

  for (let place = placeOf(rest, name); place !== -1; place = placeOf(rest, name)) {
    rest = `${rest.slice(0, place)}${NAME_MARK}${rest.slice(place + name.length)}`;
  }

  return rest;
}

export type Answers = { name: string; texts: readonly string[] };

/** For a call that names something hidden. The answer has to be the one that something gets that does not exist. */
export function judgeGuess(
  { way, reader }: { way: HidingWay; reader: Reader },
  hidden: Answers,
  nowhere: Answers,
): Verdict {
  const plain = nowhere.texts.map((text) => withoutName(text, nowhere.name));
  const other = hidden.texts.find((text, index) => withoutName(text, hidden.name) !== plain[index]);
  if (maySee(way, reader)) return other === undefined ? { fault: 'missing', found: SHOWS_NOTHING } : null;
  if (other === undefined) return null;

  return { fault: 'leak', found: `${HAS_SOMETHING}: ${shown(other)}` };
}
