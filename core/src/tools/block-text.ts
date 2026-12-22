import type { GNode, Ref } from '../graph/graph-entities.ts';
import { LINE_BREAK } from '../shared/text-patterns.ts';
import { titleOf } from './graph-read-rendering.ts';
import type { OutlineItem } from './graph-read-rendering.ts';

/** How features that read one page of their own (skills, projects) turn its blocks into text. */

const OUTLINE_INDENT = '  ';
const HEADING_MARK = /^#{1,6}\s+/u;

/** The targets of links that a model may not see, by id. */
export type HiddenReferences = Map<number, Ref>;

/** For text that only the user sees. */
export const NOTHING_HIDDEN: HiddenReferences = new Map();

export function blockLines(block: GNode, hidden: HiddenReferences): string[] {
  return titleOf(block, hidden).trim().split(LINE_BREAK);
}

/** The first line of a block, without its heading mark. */
export function blockName(block: GNode, hidden: HiddenReferences): string {
  return (blockLines(block, hidden)[0] ?? '').replace(HEADING_MARK, '').trim();
}

/** Keeps line breaks: the user's instructions can hold a template or a code block. */
export function outlineText({ node, depth }: OutlineItem, hidden: HiddenReferences): string {
  const indent = OUTLINE_INDENT.repeat(depth);
  return `${indent}- ${blockLines(node, hidden).join(`\n${indent}${OUTLINE_INDENT}`)}`;
}
