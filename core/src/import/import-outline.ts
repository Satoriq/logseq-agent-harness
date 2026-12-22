import { inertGraphText } from '../shared/inert-text.ts';
import { LINE_BREAK } from '../shared/text-patterns.ts';
import type { ImportBlock } from './import-types.ts';

const INDENT = '  ';
const FENCE = '```';
const FENCE_IN_CODE = "'''";
const AI_MENTION = /@ai\b/giu;
/** Would end the block early, or start one of its own. */
const FENCE_MARK = /`{3,}/gu;
const LIST_OR_HEADING_MARK = /^(?:[-*+]\s+|#{1,6}\s+)+/u;

/** Words of a file from outside. In the graph they must not link, tag, load or start anything. */
export function inertLine(text: string): string {
  const line = inertGraphText(text.split(LINE_BREAK).join(' '), Number.MAX_SAFE_INTEGER);
  return line.split(LINE_BREAK).join(' ').replace(LIST_OR_HEADING_MARK, '').trim();
}

/** Logseq reads no links or tags inside code, so it stays as it was. */
function codeLines({ text, code }: ImportBlock): string[] {
  const lines = text.replace(FENCE_MARK, FENCE_IN_CODE).replace(AI_MENTION, 'AI').split(LINE_BREAK);
  return [`${FENCE}${code?.language ?? ''}`, ...lines, FENCE];
}

function blockLines(block: ImportBlock, depth: number): string[] {
  const indent = INDENT.repeat(depth);
  const [first = '', ...more] = block.code ? codeLines(block) : [inertLine(block.text)];
  if (first === '') return block.children.flatMap((child) => blockLines(child, depth));

  return [
    `${indent}- ${first}`,
    ...more.map((line) => `${indent}${INDENT}${line}`),
    ...block.children.flatMap((child) => blockLines(child, depth + 1)),
  ];
}

function plainLines(block: ImportBlock, depth: number): string[] {
  const words = block.code
    ? block.text.replace(FENCE_MARK, FENCE_IN_CODE).replace(AI_MENTION, 'AI')
    : inertLine(block.text);
  const under = block.children.flatMap((child) => plainLines(child, words === '' ? depth : depth + 1));
  return words === '' ? under : [`${depth} ${words.trim()}`, ...under];
}

/** The words of a section and what is under it, as Logseq keeps them. For comparing a file with the notes. */
export function sectionText(section: ImportBlock): string {
  return plainLines(section, 0).join('\n');
}

/** The outline that Logseq reads as blocks. */
export function importOutline(blocks: readonly ImportBlock[]): string {
  return blocks.flatMap((block) => blockLines(block, 0)).join('\n');
}

export function countBlocks(blocks: readonly ImportBlock[]): number {
  return blocks.reduce((total, { children }) => total + 1 + countBlocks(children), 0);
}
