import { LINE_BREAK } from '../shared/text-patterns.ts';
import type { ImportBlock } from './import-types.ts';
import { splitLongText } from './plain-paragraphs.ts';

/** What one person said, with the time it began. */
type Turn = { seconds: number | null; speaker: string | null; text: string };
export type Transcript = { sections: ImportBlock[]; people: string[] };

const TIME = String.raw`(?:(\d{1,2}):)?(\d{1,2}):(\d{2})(?:[.,]\d{1,3})?`;
const CUE_TIMING = new RegExp(String.raw`^\s*${TIME}\s*-->\s*`, 'u');
/** "[00:01:02] Ann: hello" and "00:01:02 hello". */
const LEADING_TIME = new RegExp(String.raw`^\s*[[(]?${TIME}[\])]?(?:\s*[-–]\s*|\s+|$)(.*)$`, 'u');
/** "Ann Lee  0:03" above what Ann said. */
const SPEAKER_AND_TIME = new RegExp(String.raw`^\s*(\p{L}[^:[\]()]{0,60}?)\s*[[(]?\s*${TIME}\s*[\])]?\s*:?\s*$`, 'u');
const SPEAKER = /^\s*(\p{L}[\p{L}\p{M}\d.'’() -]{0,50}):\s+(\S.*)$/u;
const VOICE_TAG = /<v(?:\.[^\s>]+)*\s+([^>]+)>/iu;
const CUE_TAG = /<\/?[a-z\d][^>]*>/giu;
const CUE_NUMBER = /^\d+$/u;
const VTT_HEADER = /^WEBVTT(?:\s|$)/u;
const MARKDOWN_STRUCTURE = /^\s*(?:#{1,6}\s|`{3,}|~{3,}|[|>]|[-*+]\s)/u;
const CUE_BLOCK_BREAK = /\n\s*\n/u;
const SECONDS_PER_MINUTE = 60;
const SECONDS_PER_HOUR = 3600;
/** Short turns share a block until it is about this long. */
const PARAGRAPH_CHARACTERS = 600;
/** Someone named once can be a word with a colon, such as "Note: …". */
const MIN_NAMED_TURNS = 2;
/** So many lines with a time or a speaker make a text file a transcript. */
const MIN_TRANSCRIPT_TURNS = 3;
const MAX_PEOPLE = 50;

function secondsOf([hours, minutes, seconds]: readonly (string | undefined)[]): number {
  return Number(hours ?? 0) * SECONDS_PER_HOUR + Number(minutes) * SECONDS_PER_MINUTE + Number(seconds);
}

function clock(total: number): string {
  const parts = [Math.floor(total / SECONDS_PER_HOUR), Math.floor(total / SECONDS_PER_MINUTE) % SECONDS_PER_MINUTE];
  return [...parts, total % SECONDS_PER_MINUTE].map((part) => String(part).padStart(2, '0')).join(':');
}

function spoken(line: string): Pick<Turn, 'speaker' | 'text'> {
  const [, speaker, text] = SPEAKER.exec(line) ?? [];
  return speaker !== undefined && text !== undefined
    ? { speaker: speaker.trim(), text }
    : { speaker: null, text: line };
}

/** `.vtt` and `.srt`: a line with two times, then the words. */
function cueTurns(source: string): Turn[] {
  return source.split(CUE_BLOCK_BREAK).flatMap((block) => {
    const lines = block.split('\n');
    const index = lines.findIndex((line) => CUE_TIMING.test(line));
    if (index === -1) return [];

    const seconds = secondsOf((CUE_TIMING.exec(lines[index] ?? '') ?? []).slice(1));
    const said = lines.slice(index + 1);
    const voice = VOICE_TAG.exec(said.join(' '))?.[1]?.trim() ?? null;
    const words = said.join(' ').replace(CUE_TAG, '').trim();
    if (words === '') return [];

    return [voice === null ? { seconds, ...spoken(words) } : { seconds, speaker: voice, text: words }];
  });
}

function lineTurn(line: string, above: Pick<Turn, 'seconds' | 'speaker'>): Turn {
  const timed = LEADING_TIME.exec(line);
  const { speaker, text } = spoken(timed ? (timed.at(-1) ?? '') : line);
  return {
    seconds: timed ? secondsOf(timed.slice(1)) : above.seconds,
    speaker: speaker ?? above.speaker,
    text: text.trim(),
  };
}

/** Notes apps write "[00:01:02] Ann: …", "Ann: …", or a line with the name and the time above the words. */
function lineTurns(source: string): Turn[] {
  const turns: Turn[] = [];
  let above: Pick<Turn, 'seconds' | 'speaker'> = { seconds: null, speaker: null };

  for (const line of source.split('\n')) {
    const [heading, speaker, ...time] = SPEAKER_AND_TIME.exec(line) ?? [];

    if (heading !== undefined) {
      above = { speaker: speaker?.trim() ?? null, seconds: secondsOf(time) };
    } else if (line.trim() !== '') {
      const turn = lineTurn(line, above);
      if (turn.text !== '') turns.push(turn);

      above = { seconds: null, speaker: above.speaker };
    }
  }

  return turns;
}

/** One block per few short turns. A block per turn would make hundreds of tiny ones. */
function paragraphs(turns: readonly Turn[]): string[] {
  const blocks: string[] = [];
  let current = '';
  let lastSpeaker: string | null = null;

  for (const { seconds, speaker, text } of turns) {
    const isFull = current.length >= PARAGRAPH_CHARACTERS;
    if (isFull) blocks.push(current);

    const isNew = isFull || current === '';
    const time = isNew && seconds !== null ? `[${clock(seconds)}] ` : '';
    const name = speaker !== null && (isNew || speaker !== lastSpeaker) ? `${speaker}: ` : '';
    current = isNew ? `${time}${name}${text}` : `${current} ${name}${text}`;
    lastSpeaker = speaker;
  }

  return [...blocks, current].filter((block) => block !== '').flatMap(splitLongText);
}

function peopleIn(turns: readonly Turn[]): string[] {
  const counts = new Map<string, number>();
  for (const { speaker } of turns) if (speaker !== null) counts.set(speaker, (counts.get(speaker) ?? 0) + 1);

  return [...counts]
    .filter(([, count]) => count >= MIN_NAMED_TURNS)
    .map(([name]) => name)
    .slice(0, MAX_PEOPLE);
}

function transcriptOf(turns: readonly Turn[]): Transcript {
  return { sections: paragraphs(turns).map((text) => ({ text, children: [] })), people: peopleIn(turns) };
}

export function readCues(text: string): Transcript {
  return transcriptOf(cueTurns(text.split(LINE_BREAK).join('\n')));
}

function looksLikeCaptions(source: string): boolean {
  return source
    .trim()
    .split(CUE_BLOCK_BREAK)
    .every((block) => {
      const [first = '', second = ''] = block.split('\n', 2);
      return (
        VTT_HEADER.test(first) || CUE_TIMING.test(first) || (CUE_NUMBER.test(first.trim()) && CUE_TIMING.test(second))
      );
    });
}

/** Null when the text doesn't look like one, so that a meeting's written notes keep their headings. */
export function readSpokenText(text: string): Transcript | null {
  const lines = text.split(LINE_BREAK);
  const source = lines.join('\n');
  // A subtitle example in a README must not replace the surrounding document.
  if (lines.some((line) => MARKDOWN_STRUCTURE.test(line))) return null;
  if (lines.some((line) => CUE_TIMING.test(line))) return looksLikeCaptions(source) ? readCues(text) : null;

  const timed = lines.filter((line) => LEADING_TIME.test(line) || SPEAKER_AND_TIME.test(line)).length;
  const turns = lineTurns(source);
  const isTranscript = timed >= MIN_TRANSCRIPT_TURNS || peopleIn(turns).length >= MIN_NAMED_TURNS;
  return isTranscript ? transcriptOf(turns) : null;
}
