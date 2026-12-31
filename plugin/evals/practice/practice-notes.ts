import { createHash } from 'node:crypto';
import { PROJECT_INSTRUCTIONS_PROPERTY } from '../../../core/src/contracts/projects.ts';
import { dayTitle, parseNotes, readNoteFiles } from '../eval-notes.ts';
import type { EvalBlock, EvalPage } from '../eval-notes.ts';
import { MAIN_LANGUAGE } from '../evals-constants.ts';
import {
  BACKGROUND_WRITTEN,
  BACKGROUND_YEARS_BACK,
  DAY_UUID,
  PRACTICE_NOTES_FOLDER,
  PRACTICE_PROPERTIES,
  PRACTICE_TAGS,
  TASK_PROPERTY,
  VALUE_SEPARATOR,
  WRITTEN,
} from './practice-constants.ts';

/** Facts about a block or page at the end of its line, such as `{priority: High; deadline: 2026-05-20}`. */
const ATTRIBUTES = / \{([^{}]+)\}$/u;
const ATTRIBUTE_SEPARATOR = '; ';
const ATTRIBUTE = /^([a-z]+): (.+)$/u;
const TRAILING_TAG = / #(\w+)$/u;
/** A link to a block, written with its ^key. */
const KEY_LINK = /\[\[\^([a-z0-9-]+)\]\]/gu;
const PAGE_LINK = /\[\[([^[\]]+)\]\]/gu;
const LINK_LIST_SEPARATOR = /\]\], \[\[/gu;
const LINK_MARKS = /\[\[|\]\]/gu;
const YEAR = /\b20[12]\d\b/gu;
const DAY_TITLE = /^([A-Z][a-z]{2}) (\d{1,2})(?:st|nd|rd|th), (\d{4})$/u;
const BLOCK_UUID = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/u;

const PAGE_UUID_PREFIX = 'e7a1da7b';
const UUID_PARTS = /^(.{4})(.{3})(.{3})(.{12}).*$/u;
const UUID_FORMAT = `${PAGE_UUID_PREFIX}-$1-4$2-8$3-$4`;
const YEAR_CHARS = 4;
const TWO_DIGITS = 2;

/** Property names with their values as text: "High", "2026-05-20", "yes", or the title of a linked page. */
export type Properties = Record<string, string>;

export type PracticeBlock = {
  uuid: string;
  /** The name that tasks use for this block. */
  key: string | null;
  text: string;
  tags: string[];
  properties: Properties;
  /** The day it was written, as "2026-05-20". */
  written: string;
  children: PracticeBlock[];
  /** The UUID of another block that this one shows in its place, as Logseq's embeds do. */
  shows?: string;
};

export type PracticePage = {
  uuid: string;
  title: string;
  /** The date of a journal page. */
  day: string | null;
  tags: string[];
  properties: Properties;
  written: string;
  blocks: PracticeBlock[];
  /** The title of the page that this one stands below, for names such as "Work/Plans". */
  above?: string;
};

export type PracticeNotes = { pages: PracticePage[]; blocksByKey: ReadonlyMap<string, PracticeBlock> };

type Line = { text: string; tags: string[]; written: string | undefined; properties: Properties };

function hashUuid(text: string): string {
  return createHash('sha256').update(text).digest('hex').replace(UUID_PARTS, UUID_FORMAT);
}

function dayUuid(day: string): string {
  const [year, month, date] = day.split('-');
  return `${DAY_UUID.prefix}-${year}-${month}${date}-${DAY_UUID.suffix}`;
}

/** The date in the title of a journal page, such as "May 4th, 2026". */
export function dayOfTitle(title: string): string | null {
  const [, month, day = '', year] = DAY_TITLE.exec(title) ?? [];
  if (month === undefined) return null;

  const time = new Date(`${day} ${month} ${year} UTC`);
  return time.toISOString().slice(0, 'YYYY-MM-DD'.length);
}

/** Pages keep their UUID as long as they keep their name, so that a link to them can be written before they exist. */
export function pageUuid(title: string): string {
  const day = dayOfTitle(title);
  return day === null ? hashUuid(title) : dayUuid(day);
}

const plainValue = (value: string): string =>
  value.replace(LINK_LIST_SEPARATOR, VALUE_SEPARATOR).replace(LINK_MARKS, '');

/** Takes the attributes and tags off the end of a line. */
function readLine(line: string): Line {
  const [suffix = '', list = ''] = ATTRIBUTES.exec(line) ?? [];
  const entries = list === '' ? [] : list.split(ATTRIBUTE_SEPARATOR);
  const { [WRITTEN]: written, ...properties } = Object.fromEntries(
    entries.map((entry) => {
      const [, name, value] = ATTRIBUTE.exec(entry) ?? [];
      if (name === undefined || value === undefined) throw new Error(`Not a fact about a block: "${entry}"`);

      return [name, plainValue(value)];
    }),
  );
  const text = line.slice(0, line.length - suffix.length);
  const tag = TRAILING_TAG.exec(text)?.[1];
  const isTag = tag !== undefined && PRACTICE_TAGS.has(tag);
  return {
    text: isTag ? text.replace(TRAILING_TAG, '') : text,
    tags: isTag ? [tag] : [],
    written,
    properties,
  };
}

function toBlock({ uuid, key, text, status, children }: EvalBlock, pageWritten: string): PracticeBlock {
  const { written = pageWritten, properties, ...line } = readLine(text);
  return {
    ...{ uuid, key, written, ...line },
    properties: status === null ? properties : { [TASK_PROPERTY.status]: status, ...properties },
    children: children.map((child) => toBlock(child, pageWritten)),
  };
}

/** The notes have a project's instructions as a list on its page. The panel keeps them in a property of the page. */
function projectInstructions(blocks: readonly EvalBlock[]): Properties {
  const lines = blocks
    .filter(({ text }) => text === PROJECT_INSTRUCTIONS_PROPERTY)
    .flatMap(({ children }) => children.map(({ text }) => text));
  return lines.length === 0 ? {} : { [PROJECT_INSTRUCTIONS_PROPERTY]: lines.join('\n') };
}

function toPage({ title: heading, isJournal, tags, blocks }: EvalPage, defaultWritten: string): PracticePage {
  const { text, properties: own, written = isJournal ? heading : defaultWritten } = readLine(heading);
  const title = isJournal ? dayTitle(text) : text;
  const properties = { ...own, ...projectInstructions(blocks) };
  return {
    ...{ uuid: pageUuid(title), title, day: isJournal ? text : null, tags, properties, written },
    blocks: blocks
      .filter((block) => block.text !== PROJECT_INSTRUCTIONS_PROPERTY)
      .map((block) => toBlock(block, written)),
  };
}

export function flattenPractice(blocks: readonly PracticeBlock[]): PracticeBlock[] {
  return blocks.flatMap((block) => [block, ...flattenPractice(block.children)]);
}

const emptyPage = (title: string): PracticePage => ({
  ...{ uuid: pageUuid(title), title, day: dayOfTitle(title), tags: [], properties: {} },
  ...{ written: BACKGROUND_WRITTEN, blocks: [] },
});

/** The pages that a block links to, in its text or as the day in a property. */
function linksOf({ text, properties }: PracticeBlock): string[] {
  const days = Object.entries(properties).filter(([name]) => PRACTICE_PROPERTIES.get(name) === 'day');
  return [...[...text.matchAll(PAGE_LINK)].map(([, title = '']) => title), ...days.map(([, day]) => dayTitle(day))];
}

/** Logseq makes a page for every link. So do we, for links to a page that the notes don't have. */
function linkedPages(pages: readonly PracticePage[]): PracticePage[] {
  const titles = pages.flatMap((page) => flattenPractice(page.blocks)).flatMap(linksOf);
  const known = new Set(pages.map(({ title }) => title));
  const missing = titles.filter((title) => !known.has(title) && !BLOCK_UUID.test(title));
  return [...new Set(missing)].map(emptyPage);
}

/** Replaces `[[^key]]` by the way Logseq stores a link to a block. */
export function resolveKeyLinks(text: string, blocksByKey: ReadonlyMap<string, { uuid: string }>): string {
  return text.replace(KEY_LINK, (_link, key: string) => {
    const block = blocksByKey.get(key);
    if (!block) throw new Error(`A link names ^${key}, which no block has`);

    return `[[${block.uuid}]]`;
  });
}

/** Reads notes in the format of the README, with the attributes at the end of a line. */
export function parsePractice(markdown: string, written: string): PracticePage[] {
  return parseNotes(markdown, MAIN_LANGUAGE).map((page) => toPage(page, written));
}

export function collectPractice(own: PracticePage[], background: PracticePage[]): PracticeNotes {
  const blocks = own.flatMap((page) => flattenPractice(page.blocks));
  const keyed = blocks.flatMap((block) => (block.key === null ? [] : [[block.key, block] as const]));
  const blocksByKey = new Map(keyed);
  if (blocksByKey.size < keyed.length) throw new Error('Two blocks of the practice notes have the same key');

  for (const block of blocks) block.text = resolveKeyLinks(block.text, blocksByKey);

  const pages = [...own, ...background];
  const titles = pages.map(({ title }) => title);
  const repeated = titles.find((title, index) => titles.indexOf(title) !== index);
  if (repeated !== undefined) throw new Error(`Two pages have the title "${repeated}"`);

  return { pages: [...pages, ...linkedPages(pages)], blocksByKey };
}

/** The example notes of the search evals as older notes, so that the practice notes are not alone in their graph. */
async function readBackground(): Promise<PracticePage[]> {
  const files = await readNoteFiles(MAIN_LANGUAGE);
  const older = files.map((text) =>
    text.replace(YEAR, (year) => String(Number(year) - BACKGROUND_YEARS_BACK).padStart(YEAR_CHARS, '0')),
  );
  return older.flatMap((text) => parsePractice(text, BACKGROUND_WRITTEN));
}

export async function readPracticeNotes(): Promise<PracticeNotes> {
  const [files, background] = await Promise.all([readNoteFiles(PRACTICE_NOTES_FOLDER), readBackground()]);
  return collectPractice(
    files.flatMap((text) => parsePractice(text, BACKGROUND_WRITTEN)),
    background,
  );
}

/** "2026-05-04" as Logseq's number for that day. */
export const journalNumber = (day: string): string =>
  day
    .split('-')
    .map((part) => part.padStart(TWO_DIGITS, '0'))
    .join('');
