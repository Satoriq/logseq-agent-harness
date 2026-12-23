import { createHash } from 'node:crypto';
import { readdir, readFile } from 'node:fs/promises';
import {
  EVAL_LANGUAGES,
  EVAL_UUID_PREFIX,
  LINKED_NOTES_FOLDER,
  MAIN_LANGUAGE,
  TASK_STATUSES,
} from './evals-constants.ts';
import type { EvalLanguage } from './evals-constants.ts';

const NOTES_FOLDER = new URL('./notes/', import.meta.url);
const NOTES_FILE = /\.md$/u;
const PAGE_HEADING = /^# (.+)$/u;
const BLOCK_LINE = /^( *)- (.+)$/u;
const BLOCK_KEY = / \^([a-z0-9-]+)$/u;
const TASK_MARKER = /^([A-Z]+) (?=\S)/u;
const PAGE_TAG = / #(\S+)/gu;
const JOURNAL_DATE = /^\d{4}-\d\d-\d\d$/u;
/** A link to a day is written like the heading of that day. */
const DAY_LINK = /\[\[(\d{4}-\d\d-\d\d)\]\]/gu;
const SPACES_PER_LEVEL = 2;

/** The parts of a UUID after the prefix, taken from the start of a hash. */
const UUID_PARTS = /^(.{4})(.{3})(.{3})(.{12}).*$/u;
const UUID_FORMAT = `${EVAL_UUID_PREFIX}-$1-4$2-8$3-$4`;

export type EvalBlock = {
  uuid: string;
  /** The name that questions use for this block. */
  key: string | null;
  text: string;
  status: string | null;
  children: EvalBlock[];
};

export type EvalPage = {
  language: EvalLanguage;
  title: string;
  isJournal: boolean;
  tags: string[];
  blocks: EvalBlock[];
};

export type EvalNotes = { pages: EvalPage[]; blocksByKey: ReadonlyMap<string, EvalBlock> };

const MONTH_FORMAT = new Intl.DateTimeFormat('en-US', { month: 'short', timeZone: 'UTC' });
const ORDINAL_RULES = new Intl.PluralRules('en-US', { type: 'ordinal' });
const ORDINAL_ENDINGS: Partial<Record<Intl.LDMLPluralRule, string>> = { one: 'st', two: 'nd', few: 'rd' };

/** The title that Logseq gives to a day when its date format was never changed: "Mar 4th, 2025". */
export function dayTitle(isoDate: string): string {
  const date = new Date(isoDate);
  const day = date.getUTCDate();
  const ending = ORDINAL_ENDINGS[ORDINAL_RULES.select(day)] ?? 'th';
  return `${MONTH_FORMAT.format(date)} ${day}${ending}, ${date.getUTCFullYear()}`;
}

/** The same text in the same place always gets the same UUID; an edited block gets a new one. */
function blockUuid(path: readonly string[]): string {
  const hash = createHash('sha256').update(path.join('\n')).digest('hex');
  return hash.replace(UUID_PARTS, UUID_FORMAT);
}

function parsePage(heading: string, language: EvalLanguage): EvalPage {
  const tags = [...heading.matchAll(PAGE_TAG)].map((match) => match[1] ?? '');
  const title = heading.replace(PAGE_TAG, '').trim();
  return { language, title, isJournal: JOURNAL_DATE.test(title), tags, blocks: [] };
}

function parseBlock(line: string, parentPath: readonly string[]): { block: EvalBlock; path: string[] } {
  const key = BLOCK_KEY.exec(line)?.[1] ?? null;
  const content = line.replace(BLOCK_KEY, '').replace(DAY_LINK, (_link, isoDate: string) => `[[${dayTitle(isoDate)}]]`);
  const status = TASK_STATUSES.get(TASK_MARKER.exec(content)?.[1] ?? '') ?? null;
  const text = status === null ? content : content.replace(TASK_MARKER, '');
  const path = [...parentPath, text];
  return { block: { uuid: blockUuid(path), key, text, status, children: [] }, path };
}

/** Reads `# Page` headings and the outline of `- blocks` under each. */
export function parseNotes(markdown: string, language: EvalLanguage): EvalPage[] {
  const pages: EvalPage[] = [];
  /** The open block of each level, the page itself first. */
  let parents: { children: EvalBlock[]; path: readonly string[] }[] = [];

  for (const line of markdown.split('\n').filter((entry) => entry.trim() !== '')) {
    const heading = PAGE_HEADING.exec(line)?.[1];
    const [, indent = '', content] = BLOCK_LINE.exec(line) ?? [];

    if (heading !== undefined) {
      const page = parsePage(heading, language);
      pages.push(page);
      parents = [{ children: page.blocks, path: [page.title] }];
      continue;
    }

    const level = indent.length / SPACES_PER_LEVEL;
    const parent = parents[level];
    if (content === undefined || !parent) throw new Error(`This line fits no page or parent block: "${line}"`);

    const { block, path } = parseBlock(content, parent.path);
    parent.children.push(block);
    parents = [...parents.slice(0, level + 1), { children: block.children, path }];
  }

  return pages;
}

export function flattenBlocks(blocks: readonly EvalBlock[]): EvalBlock[] {
  return blocks.flatMap((block) => [block, ...flattenBlocks(block.children)]);
}

export function collectNotes(pages: EvalPage[]): EvalNotes {
  const blocksByKey = new Map<string, EvalBlock>();
  const uuids = new Set<string>();

  for (const block of pages.flatMap((page) => flattenBlocks(page.blocks))) {
    if (uuids.has(block.uuid)) throw new Error(`The same block is in the notes twice: "${block.text}"`);
    if (block.key !== null && blocksByKey.has(block.key)) throw new Error(`Two blocks have the key ^${block.key}`);

    uuids.add(block.uuid);
    if (block.key !== null) blocksByKey.set(block.key, block);
  }

  return { pages, blocksByKey };
}

/** The text of every notes file in a folder. */
export async function readNoteFiles(name: string): Promise<string[]> {
  const folder = new URL(`${name}/`, NOTES_FOLDER);
  const files = (await readdir(folder)).filter((file) => NOTES_FILE.test(file)).sort();
  return Promise.all(files.map((file) => readFile(new URL(file, folder), 'utf8')));
}

export async function readFolder(name: string, language: EvalLanguage): Promise<EvalPage[]> {
  return (await readNoteFiles(name)).flatMap((text) => parseNotes(text, language));
}

/** The notes of the search evals. */
export async function readEvalNotes(): Promise<EvalNotes> {
  const languages = EVAL_LANGUAGES.map((language) => readFolder(language, language));
  return collectNotes((await Promise.all(languages)).flat());
}

/** The notes of the agent evals. They are apart, so that they never change a score of the search evals. */
export async function readLinkedNotes(): Promise<EvalNotes> {
  return collectNotes(await readFolder(LINKED_NOTES_FOLDER, MAIN_LANGUAGE));
}
