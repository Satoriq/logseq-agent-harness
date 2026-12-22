import { readFile } from 'node:fs/promises';
import { collectNotes, flattenBlocks, parseNotes, readFolder } from './eval-notes.ts';
import type { EvalNotes, EvalPage } from './eval-notes.ts';
import { DEEP_NOTES_FOLDER, MAIN_LANGUAGE } from './evals-constants.ts';

const ORDINARY_DAYS_FILE = new URL('./notes/deep/ordinary-days.json', import.meta.url);
const YEAR = 2025;
const DAYS = 365;
const ISO_DATE_CHARS = 10;
const PLACEHOLDER = /\{(n|m|person)\}/gu;

/** Ordinary lines of each day besides the ferry and the dog. */
const OTHER_LINES_PER_DAY = 2;
/** On every third day the user meets somebody whom a question is about, so that their pages fill up too. */
const DAYS_PER_MEETING = 3;

/** The two pages that nearly every day links to. A day with a story about one of them gets no ordinary line about it. */
const BUSY_PAGES = { ferry: '[[Ferry hut]]', dog: '[[Wren]]' } as const;

/** A large and a small number for the lines. Primes, so that they do not repeat with the days. */
const LARGE = { from: 14, choices: 47, step: 31 } as const;
const SMALL = { from: 2, choices: 7, step: 5 } as const;
/** Each list goes through its lines in steps of its own, so no two weeks look the same. */
const STEPS = { ferry: 7, dog: 5, people: 4, meetings: 3, other: 13 } as const;

type OrdinaryLines = Record<keyof typeof STEPS, string[]> & { pages: Record<string, string[]> };

function pick(list: readonly string[], position: number): string {
  return list[position % list.length] ?? '';
}

function linesOf(day: number, lines: OrdinaryLines, story: string): string[] {
  const meeting = Math.floor(day / DAYS_PER_MEETING);
  const values: Record<string, string> = {
    n: String(LARGE.from + ((day * LARGE.step) % LARGE.choices)),
    m: String(SMALL.from + ((day * SMALL.step) % SMALL.choices)),
    person: pick(lines.people, meeting * STEPS.people),
  };
  const others = Array.from({ length: OTHER_LINES_PER_DAY }, (_, index) =>
    pick(lines.other, day * STEPS.other + index),
  );
  return [
    ...(story.includes(BUSY_PAGES.ferry) ? [] : [pick(lines.ferry, day * STEPS.ferry)]),
    ...others,
    ...(story.includes(BUSY_PAGES.dog) ? [] : [pick(lines.dog, day * STEPS.dog)]),
    ...(day % DAYS_PER_MEETING === 0 ? [pick(lines.meetings, meeting * STEPS.meetings)] : []),
  ].map((line) => line.replace(PLACEHOLDER, (_match, name: string) => values[name] ?? ''));
}

function dateOf(day: number): string {
  return new Date(Date.UTC(YEAR, 0, day + 1)).toISOString().slice(0, ISO_DATE_CHARS);
}

/**
 * A year of journal days on which nothing happens that a question is about, around the days of the stories. They are
 * made here and not kept as files: every run makes the same ones.
 */
async function ordinaryPages(stories: readonly EvalPage[]): Promise<EvalPage[]> {
  const lines = JSON.parse(await readFile(ORDINARY_DAYS_FILE, 'utf8')) as OrdinaryLines;
  const storyOf = (title: string): string =>
    stories
      .filter((page) => page.title === title)
      .flatMap(({ blocks }) => flattenBlocks(blocks))
      .map(({ text }) => text)
      .join('\n');
  const days = Array.from({ length: DAYS }, (_, day): [string, string[]] => {
    const title = dateOf(day);
    return [title, linesOf(day, lines, storyOf(title))];
  });
  const markdown = [...Object.entries(lines.pages), ...days]
    .map(([title, texts]) => `# ${title}\n\n${texts.map((text) => `- ${text}`).join('\n')}`)
    .join('\n\n');
  return parseNotes(markdown, MAIN_LANGUAGE);
}

/** Several files write about the same day: its lines go onto one page. */
function mergePages(pages: readonly EvalPage[]): EvalPage[] {
  const byTitle = new Map<string, EvalPage>();

  for (const page of pages) {
    const known = byTitle.get(page.title);
    byTitle.set(page.title, known ? { ...known, blocks: [...known.blocks, ...page.blocks] } : page);
  }

  return [...byTitle.values()];
}

/** The notes of the harder agent evals: the stories, and an ordinary year around them. */
export async function readDeepNotes(): Promise<EvalNotes> {
  const stories = await readFolder(DEEP_NOTES_FOLDER, MAIN_LANGUAGE);
  return collectNotes(mergePages([...stories, ...(await ordinaryPages(stories))]));
}
