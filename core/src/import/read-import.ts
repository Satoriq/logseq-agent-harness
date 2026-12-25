import { CARRIAGE_RETURN_LINE_BREAK } from '../shared/text-patterns.ts';
import { readDay } from '../projects/project-records.ts';
import type { Day } from '../projects/project-records.ts';
import { inertLine } from './import-outline.ts';
import { IMPORT_FACT, ImportError, MAX_IMPORT_CHARACTERS, MAX_IMPORT_TITLE_CHARACTERS } from './import-types.ts';
import type { ImportBlock, ImportedItem, ImportFile, ImportKind } from './import-types.ts';
import { readMarkdown } from './markdown-document.ts';
import { readCues, readSpokenText } from './transcript.ts';

const BYTE_ORDER_MARK = /^\uFEFF/u;
const CUE_FILE = /\.(?:vtt|srt)$/iu;
const FILE_EXTENSION = /\.[a-z\d]{1,8}$/iu;
/** Notion puts the page's id at the end of the name. */
const NOTION_ID = /\s+[0-9a-f]{32}$/iu;
const FOLDERS = /^.*[\\/]/u;
const DAY_IN_NAME = /(?<!\d)(\d{4})[-_. ]?(\d{2})[-_. ]?(\d{2})(?!\d)/u;
const NAME_SEPARATORS = /[_\s]+/gu;
const EDGE_MARKS = /^[\s\-–.,_]+|[\s\-–.,_]+$/gu;

const IMPORT_ERROR = {
  empty: (name: string) => `“${name}” has no text that can be imported.`,
  tooLong: (name: string) => `“${name}” is too long to import at once. Split it into smaller files.`,
} as const;

/** Subtitles are always speech. For the rest the user says what it is. */
export function likelyKind(name: string): ImportKind | null {
  return CUE_FILE.test(name) ? 'meeting' : null;
}

function dayInName(name: string): Day | null {
  const [, year, month, date] = DAY_IN_NAME.exec(name) ?? [];
  return year === undefined ? null : readDay(`${year}-${month}-${date}`);
}

function titleFromName(name: string): string {
  const plain = name.replace(FOLDERS, '').replace(FILE_EXTENSION, '').replace(NOTION_ID, '');
  const withoutDay = plain.replace(DAY_IN_NAME, ' ').replace(NAME_SEPARATORS, ' ').replace(EDGE_MARKS, '');
  return withoutDay === '' ? plain.trim() : withoutDay;
}

/** A file often starts with its own title. Then what is under it moves up. A title alone is the text itself. */
function withoutTitle(sections: readonly ImportBlock[], title: string | undefined): [string | null, ImportBlock[]] {
  const [first, ...rest] = sections;
  if (first === undefined || (first.children.length === 0 && rest.length === 0)) return [null, [...sections]];

  const isWhole = !first.code && rest.length === 0;
  const isTitle = !first.code && first.text.toLowerCase() === title?.toLowerCase();
  return isWhole || isTitle ? [first.text, [...first.children, ...rest]] : [null, [...sections]];
}

function contentOf({ name, text, kind }: ImportFile): { sections: ImportBlock[]; people: string[]; isSpeech: boolean } {
  const cues = CUE_FILE.test(name);
  const readSpeech = cues ? readCues : readSpokenText;
  const spoken = cues || kind === 'meeting' ? readSpeech(text) : null;
  if (spoken?.sections.length) return { ...spoken, isSpeech: true };

  return { sections: readMarkdown(text), people: [], isSpeech: false };
}

function factsOf(date: Day | null, people: readonly string[]): string[] {
  const names = people.map(inertLine).filter(Boolean).join(', ');
  return [
    ...(date === null ? [] : [`${IMPORT_FACT.date}: ${date}`]),
    ...(names === '' ? [] : [`${IMPORT_FACT.people}: ${names}`]),
  ];
}

/** Weekly meetings have the same name, so the day tells them apart. */
function shownTitle(title: string, { kind }: ImportFile, date: Day | null): string {
  const words = inertLine(title).slice(0, MAX_IMPORT_TITLE_CHARACTERS).trim();
  return kind === 'meeting' && date !== null ? `${words} (${date})` : words;
}

export function readImport(file: ImportFile): ImportedItem {
  const { name, text, kind, title: givenTitle } = file;
  if (text.length > MAX_IMPORT_CHARACTERS) throw new ImportError(IMPORT_ERROR.tooLong(name));

  const content = contentOf({
    ...file,
    text: text.replace(BYTE_ORDER_MARK, '').replace(CARRIAGE_RETURN_LINE_BREAK, '\n'),
  });
  const title = givenTitle ?? titleFromName(name);
  const [ownTitle, sections] = content.isSpeech ? [null, content.sections] : withoutTitle(content.sections, title);
  if (sections.length === 0) throw new ImportError(IMPORT_ERROR.empty(name));

  const date = file.date ?? dayInName(name);
  return {
    kind,
    title: shownTitle(givenTitle ?? ownTitle ?? title, file, date),
    facts: factsOf(date, file.people ?? content.people),
    sections,
  };
}
