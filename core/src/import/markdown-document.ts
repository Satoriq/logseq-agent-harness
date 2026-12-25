import { LINE_BREAK } from '../shared/text-patterns.ts';
import type { ImportBlock } from './import-types.ts';
import { splitLongText } from './plain-paragraphs.ts';

const HEADING = /^(#{1,6})\s+(.+?)\s*#*$/u;
const LIST_ITEM = /^(\s*)(?:[-*+]|\d{1,3}[.)])\s+(.*)$/u;
const FENCE = /^\s*(`{3,}|~{3,})\s*([\w+-]{0,20})/u;
const RULE = /^\s*(?:-{3,}|\*{3,}|_{3,})\s*$/u;
const TABLE_DIVIDER = /^\s*\|?[\s:|-]*-{2,}[\s:|-]*$/u;
const TABLE_ROW = /^\s*\|(.*)\|\s*$/u;
const QUOTE_MARK = /^\s*(?:>\s?)+/u;
/** Notion links its own exported files, whose names mean nothing in the graph. */
const LOCAL_FILE_LINK = /(?<!!)\[([^\]\n]+)\]\((?!https?:|mailto:)[^)\n]*\)/giu;
const LEADING_SPACES = /^ */u;
const TAB = /\t/gu;
/** Below any heading, so the outline of a list never ends one. */
const LIST_LEVEL = 10;

type Open = { level: number; children: ImportBlock[] };

function indentOf(line: string): number {
  return LEADING_SPACES.exec(line)?.[0].length ?? 0;
}

/** Builds the outline line by line: text goes under the heading or list item above it. */
class OutlineBuilder {
  readonly sections: ImportBlock[] = [];
  #open: Open[] = [{ level: 0, children: this.sections }];
  #paragraph: string[] = [];
  #paragraphIndent = 0;

  /** `level`: how deep the block is. What follows goes under it until a block of the same level. */
  open(level: number, text: string): void {
    this.endParagraph();
    this.#closeTo(level);
    const block: ImportBlock = { text, children: [] };
    this.#parent().push(block);
    this.#open.push({ level, children: block.children });
  }

  addLine(line: string): void {
    if (this.#paragraph.length === 0) this.#paragraphIndent = indentOf(line);

    this.#paragraph.push(line.trim());
  }

  endParagraph(): void {
    if (this.#paragraph.length === 0) return;

    this.#closeTo(LIST_LEVEL + this.#paragraphIndent);
    const children = splitLongText(this.#paragraph.join(' ')).map((text) => ({ text, children: [] }));
    this.#parent().push(...children);
    this.#paragraph = [];
  }

  addBlock(block: ImportBlock, indent: number): void {
    this.endParagraph();
    this.#closeTo(LIST_LEVEL + indent);
    this.#parent().push(block);
  }

  #parent(): ImportBlock[] {
    return (this.#open.at(-1) as Open).children;
  }

  #closeTo(level: number): void {
    this.#open = this.#open.filter((entry) => entry.level < level);
  }
}

/** The line after the closing fence, or the end when the file has none. */
function readCode(lines: readonly string[], start: number, outline: OutlineBuilder): number {
  const [, fence = '', language = ''] = FENCE.exec(lines[start] ?? '') ?? [];
  const end = lines.findIndex((line, index) => index > start && line.trim().startsWith(fence));
  const last = end === -1 ? lines.length : end;
  const text = lines.slice(start + 1, last).join('\n');
  outline.addBlock({ text, code: { language }, children: [] }, indentOf(lines[start] ?? ''));
  return last + 1;
}

/** True when the line was a heading, a list item or a row of a table. */
function readMarkedLine(line: string, outline: OutlineBuilder): boolean {
  const [, marks, heading] = HEADING.exec(line) ?? [];
  const [, indent, item] = LIST_ITEM.exec(line) ?? [];
  const [, row] = TABLE_ROW.exec(line) ?? [];

  if (marks !== undefined && heading !== undefined) outline.open(marks.length, heading);
  else if (indent !== undefined && item !== undefined) outline.open(LIST_LEVEL + indent.length, item);
  else if (row !== undefined) outline.addBlock({ text: row.trim(), children: [] }, indentOf(line));
  else return false;

  return true;
}

function readLine(line: string, outline: OutlineBuilder): void {
  if (line.trim() === '' || RULE.test(line) || TABLE_DIVIDER.test(line)) outline.endParagraph();
  else if (!readMarkedLine(line, outline)) outline.addLine(line.replace(QUOTE_MARK, ''));
}

/** Headings and lists become the outline. Code stays one block, a table one block per row. */
export function readMarkdown(source: string): ImportBlock[] {
  const lines = source.split(LINE_BREAK);
  const outline = new OutlineBuilder();
  let index = 0;

  while (index < lines.length) {
    const line = lines[index] ?? '';

    if (FENCE.test(line)) {
      index = readCode(lines, index, outline);
    } else {
      readLine(line.replace(TAB, '  ').replace(LOCAL_FILE_LINK, '$1'), outline);
      index += 1;
    }
  }

  outline.endParagraph();
  return outline.sections;
}
