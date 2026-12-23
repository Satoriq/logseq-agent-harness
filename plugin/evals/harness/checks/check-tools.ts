import { MS_PER_SECOND } from '../../../../core/src/shared/units.ts';
import { framedText } from '../../../../core/src/tools/tool-runner.ts';
import { blockParts, pageParts } from '../../work/state-changes.ts';
import type { StateChanges } from '../../work/state-changes.ts';
import { ACCEPT } from '../lab-chat.ts';
import type { LabTurn, LabUser } from '../lab-chat.ts';
import type { HarnessLab } from '../harness-lab.ts';

/** Small things that many checks need: each one returns null when all is well, or says what is there instead. */

const MAX_SHOWN_CHARS = 240;
const SHORT_CHARS = 60;
const WHITESPACE = /\s+/gu;
const END_OF_NOTES = /\s*<\/notes>\s*$/u;
const LIST_LINE = /^- /u;
const NEXT_OFFSET = /Next offset: (\d+)/u;
const MOST_READS = 12;
const POLL_MS = 400;

export function shown(text: string): string {
  const line = text.replace(WHITESPACE, ' ').trim();
  return line.length > MAX_SHOWN_CHARS ? `${line.slice(0, MAX_SHOWN_CHARS)}…` : line;
}

export const shownStart = (text: string): string => shown(text).slice(0, SHORT_CHARS);
export const shownEnd = (text: string): string => text.replace(WHITESPACE, ' ').trim().slice(-SHORT_CHARS);

/** The notes in a result, without the frame that the tools put around them. */
export const notesIn = (result: string): string => (framedText(result) || result).replace(END_OF_NOTES, '');

/** The lines of a whole list. Follows "Next offset" to the end, as the prompt asks for. */
export async function readAll(turn: LabTurn, tool: string, input: Record<string, unknown>): Promise<string[]> {
  const lines: string[] = [];
  let offset: string | undefined = '0';

  for (let reads = 0; offset !== undefined && reads < MOST_READS; reads += 1) {
    const result = notesIn(await turn.call(tool, { ...input, offset: Number(offset) }));
    lines.push(...result.split('\n').filter((line) => LIST_LINE.test(line)));
    offset = NEXT_OFFSET.exec(result)?.[1];
  }

  return lines;
}

export const unless = (isTrue: boolean, found: string): string | null => (isTrue ? null : found);

const quoted = (words: readonly string[]): string => words.map((word) => `"${word}"`).join(', ');

/** All of these words have to be there. */
export function lacking(text: string, words: readonly string[]): string | null {
  const missing = words.filter((word) => !text.includes(word));
  return unless(missing.length === 0, `without ${quoted(missing)}: ${shown(notesIn(text))}`);
}

/** None of these words may be there. */
export function leaking(text: string, words: readonly string[]): string | null {
  const there = words.filter((word) => text.toLowerCase().includes(word.toLowerCase()));
  return unless(there.length === 0, `it has ${quoted(there)}`);
}

/** The first thing that went wrong. */
export const firstOf = (...findings: readonly (string | null)[]): string | null =>
  findings.find((finding) => finding !== null) ?? null;

export function unchanged({ pages, blocks }: StateChanges): string | null {
  const { length } = [...pages.flatMap(pageParts), ...blocks.flatMap(blockParts)];
  if (length > 0) return `${length} things are different in the graph`;

  return unless(blocks.length === 0, 'the notes stand in another order');
}

/** How many notes say exactly this. */
export async function countText(lab: HarnessLab, words: string): Promise<number> {
  return [...(await lab.state()).blocks.values()].filter(({ text }) => text === words).length;
}

export const editOf = (lab: HarnessLab, key: string, content: string): { edits: Record<string, unknown>[] } => ({
  edits: [{ uuid: lab.id(key), content }],
});

/** The user does something in Logseq while the card is open, and accepts the card after that. */
export const acceptAfter =
  (action: () => Promise<unknown>): LabUser =>
  async () => {
    await action();
    return ACCEPT;
  };

/** Looks again and again until it is there, up to this many seconds. */
export async function appears(isThere: () => Promise<boolean>, seconds: number): Promise<boolean> {
  const end = Date.now() + seconds * MS_PER_SECOND;

  while (Date.now() < end) {
    if (await isThere()) return true;

    await new Promise((resolve) => setTimeout(resolve, POLL_MS));
  }

  return false;
}
