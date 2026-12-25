import { isProjectHeading, MAX_PROJECT_BRIEF_CHARACTERS, PROJECT_HEADING } from '../contracts/projects.ts';
import { formatDate } from '../graph/graph-entities.ts';
import type { GNode } from '../graph/graph-entities.ts';
import { truncate } from '../shared/text-format.ts';
import { LINE_BREAK } from '../shared/text-patterns.ts';
import { blockLines, blockName, NOTHING_HIDDEN } from '../tools/block-text.ts';
import type { HiddenReferences } from '../tools/block-text.ts';
import { nodeIdTag, propertyLines, statusNote, tagSuffix, titleOf } from '../tools/graph-read-rendering.ts';
import type { OutlineItem } from '../tools/graph-read-rendering.ts';
import { withoutInstructions } from './agent-instruction.ts';
import { BRIEF_TEXT, FINISHED_STATUSES } from './project-constants.ts';
import { currentEntries, dueReview, entriesOf, today } from './project-entries.ts';
import type { Entry } from './project-entries.ts';

/**
 * The short version of a project's page that goes with a chat. The main headings come first and share the room
 * evenly, the other blocks get what is left. It is cut only between lines, and says so where it is.
 */

const MAX_LINE_CHARACTERS = 500;
const MAX_HEADER_CHARACTERS = 800;
/** The other blocks of the page get at least this much, if they need it. */
const RESERVED_FOR_OTHER_BLOCKS = 1_500;
/** Room for `BRIEF_TEXT.more` at the end of a part that was cut. */
const MORE_NOTE_CHARACTERS = 40;
/** More lines than the brief could show are not looked up in the graph, only counted. */
const MAX_PART_LINES = 120;
const MAX_OTHER_BLOCKS = 60;
const MAX_OTHER_BLOCK_LINES = 40;
const SHORT_BRIEF_CHARACTERS = 800;
const OUTLINE_INDENT = '  ';

/** One top-level block of a project's page, with what the model may see under it. */
export type ProjectSection = { block: GNode; items: readonly OutlineItem[] };

/** `newestFirst` also leaves out what no longer holds. */
type PartKind = { heading: string; newestFirst?: boolean; openOnly?: boolean };
/** A main heading and its lines. `omitted` counts the ones past what a brief can hold. */
type Part = {
  kind: PartKind;
  block: GNode;
  items: readonly OutlineItem[];
  omitted: number;
  overCount: number;
  due: ReadonlyMap<number, string>;
};

export type BriefPlan = {
  parts: readonly PartKind[];
  /** With the page's properties, its other blocks, and ids for reading more or adding lines. */
  isFull: boolean;
  maxCharacters: number;
};

export const FULL_BRIEF: BriefPlan = {
  parts: [
    { heading: PROJECT_HEADING.goals },
    { heading: PROJECT_HEADING.currentState, newestFirst: true },
    { heading: PROJECT_HEADING.decisions, newestFirst: true },
    { heading: PROJECT_HEADING.openQuestions, openOnly: true },
    { heading: PROJECT_HEADING.tasks, openOnly: true },
  ],
  isFull: true,
  maxCharacters: MAX_PROJECT_BRIEF_CHARACTERS,
};

/** For models in the browser, which have room for little more than the question. */
export const SHORT_BRIEF: BriefPlan = {
  parts: [{ heading: PROJECT_HEADING.currentState, newestFirst: true }],
  isFull: false,
  maxCharacters: SHORT_BRIEF_CHARACTERS,
};

/** What a brief will show, chosen before the links in it are looked up. */
export type BriefDraft = {
  plan: BriefPlan;
  page: GNode;
  parts: readonly Part[];
  others: readonly ProjectSection[];
  omittedOthers: number;
};
export type ProjectBrief = { text: string; nodes: GNode[] };

/** One line of the text (with its properties under it) and the note it shows. */
type BriefLine = { text: string; node?: GNode };

function isFinished([first]: readonly OutlineItem[]): boolean {
  return FINISHED_STATUSES.has(first?.node.status?.toLowerCase() ?? '');
}

/** The first line of an entry that waits for another look, with the day it was due. */
function dueLine(entry: Entry): [number, string][] {
  const day = dueReview(entry, today());
  return day === null || !entry[0] ? [] : [[entry[0].node.id, day]];
}

function draftPart(kind: PartKind, { block, items }: ProjectSection): Part {
  const entries = entriesOf(items).filter((entry) => !kind.openOnly || !isFinished(entry));
  const { current, overCount } = kind.newestFirst
    ? currentEntries(entries, today())
    : { current: entries, overCount: 0 };
  const lines = current.flat();
  return {
    kind,
    block,
    items: lines.slice(0, MAX_PART_LINES),
    omitted: Math.max(0, lines.length - MAX_PART_LINES),
    overCount,
    due: new Map(current.flatMap(dueLine)),
  };
}

function isUnder(heading: string): (section: ProjectSection) => boolean {
  return ({ block }) => isProjectHeading(blockName(block, NOTHING_HIDDEN), heading);
}

export function draftBrief(page: GNode, sections: readonly ProjectSection[], plan: BriefPlan): BriefDraft {
  const chosen = plan.parts.flatMap((kind) => {
    const section = sections.find(isUnder(kind.heading));
    return section ? [{ kind, section }] : [];
  });
  const main = new Set(chosen.map(({ section }) => section));
  const others = plan.isFull
    ? sections
        .filter((section) => !main.has(section))
        .map(({ block, items }) => ({ block, items: entriesOf(items).flat() }))
        .filter(({ block, items }) => block.title.trim() !== '' || items.length > 0)
    : [];
  return {
    plan,
    page: withoutInstructions(page),
    parts: chosen.map(({ kind, section }) => draftPart(kind, section)),
    others: others.slice(0, MAX_OTHER_BLOCKS),
    omittedOthers: Math.max(0, others.length - MAX_OTHER_BLOCKS),
  };
}

/** Everything whose links decide what the text may show. */
export function draftNodes({ page, parts, others }: BriefDraft): GNode[] {
  const shownOthers = others.map(({ block, items }) => ({ block, items: isOpenable(items) ? items : [] }));
  return [page, ...[...parts, ...shownOthers].flatMap(({ block, items }) => [block, ...items.map(({ node }) => node)])];
}

function isOpenable(items: readonly OutlineItem[]): boolean {
  return items.length > 0 && items.length <= MAX_OTHER_BLOCK_LINES;
}

function lengthOf(lines: readonly BriefLine[]): number {
  return lines.reduce((total, { text }) => total + text.length + 1, 0);
}

/**
 * The most each part may take so that all of them fit: short parts stay whole and the long ones share the rest.
 */
export function fairLimit(sizes: readonly number[], room: number): number {
  let left = Math.max(0, room);

  for (const [index, size] of [...sizes].sort((first, second) => first - second).entries()) {
    const share = Math.floor(left / (sizes.length - index));
    if (size > share) return share;

    left -= size;
  }

  return Number.POSITIVE_INFINITY;
}

function cutLines(lines: readonly BriefLine[], { limit, omitted }: { limit: number; omitted: number }): BriefLine[] {
  if (omitted === 0 && lengthOf(lines) <= limit) return [...lines];

  const shown: BriefLine[] = [];
  let left = limit - MORE_NOTE_CHARACTERS;

  for (const line of lines) {
    left -= lengthOf([line]);
    if (left < 0) break;

    shown.push(line);
  }

  return [...shown, { text: BRIEF_TEXT.more(lines.length - shown.length + omitted) }];
}

/** Writes the lines of one brief, with the links this model may not see taken out. */
class BriefWriter {
  readonly #draft: BriefDraft;
  readonly #hidden: HiddenReferences;

  constructor(draft: BriefDraft, hidden: HiddenReferences) {
    this.#draft = draft;
    this.#hidden = hidden;
  }

  write(): BriefLine[] {
    const { plan, others, omittedOthers } = this.#draft;
    const header = this.#header();
    const parts = this.#draft.parts.map((part) => this.#part(part));
    const blocks = others.map((section) => this.#otherBlock(section));
    const room = plan.maxCharacters - lengthOf(header);
    const reserved = Math.min(RESERVED_FOR_OTHER_BLOCKS, lengthOf(blocks.flatMap(({ open }) => open)));
    const limit = fairLimit(
      parts.map(({ heading, lines }) => lengthOf([...heading, ...lines])),
      room - reserved,
    );
    const main = parts.flatMap(({ heading, lines, omitted }) => [
      ...heading,
      ...cutLines(lines, { limit: limit - lengthOf(heading), omitted }),
    ]);
    return [...header, ...main, ...otherBlockLines(blocks, { limit: room - lengthOf(main), omitted: omittedOthers })];
  }

  #header(): BriefLine[] {
    const { page, plan } = this.#draft;
    const title = `# ${titleOf(page, this.#hidden)}${tagSuffix(page, this.#hidden)}`;
    const properties = plan.isFull ? propertyLines(page, '', this.#hidden) : [];
    return [{ text: truncate([title, ...properties].join('\n'), MAX_HEADER_CHARACTERS), node: page }];
  }

  #part({ kind, block, items, omitted, overCount, due }: Part): {
    heading: BriefLine[];
    lines: BriefLine[];
    omitted: number;
  } {
    const [, ...details] = blockLines(block, this.#hidden);
    const order = kind.newestFirst ? BRIEF_TEXT.newestFirst : '';
    const lines = [
      ...details.map((detail) => ({ text: truncate(detail, MAX_LINE_CHARACTERS) })),
      ...items.map((item) => ({
        text: this.#itemText(item, kind.newestFirst ? datedNote(item, due) : ''),
        node: item.node,
      })),
      ...(overCount > 0 ? [{ text: BRIEF_TEXT.over(overCount) }] : []),
    ];
    const nothing = { text: kind.openOnly ? BRIEF_TEXT.nothingOpen : BRIEF_TEXT.nothing };
    return {
      heading: [{ text: `\n## ${kind.heading}${order}${this.#idOf(block)}`, node: block }],
      lines: lines.length > 0 ? lines : [nothing],
      omitted,
    };
  }

  /** `closed` is the block alone, for when there is no room for what is under it. */
  #otherBlock({ block, items }: ProjectSection): { closed: BriefLine; open: BriefLine[] } {
    const words = `- ${this.#words(block)}`;
    const id = items.length > 0 ? this.#idOf(block) : '';
    const closed = { text: `${words}${items.length > 0 ? BRIEF_TEXT.closed(items.length) : ''}${id}`, node: block };
    if (!isOpenable(items)) return { closed, open: [closed] };

    const lines = items.map(({ node, depth }) => ({ text: this.#itemText({ node, depth: depth + 1 }), node }));
    return { closed, open: [{ text: `${words}${id}`, node: block }, ...lines] };
  }

  #idOf(block: GNode): string {
    return nodeIdTag(block, this.#draft.plan.isFull);
  }

  #words(node: GNode): string {
    const text = truncate(titleOf(node, this.#hidden).replace(LINE_BREAK, ' '), MAX_LINE_CHARACTERS);
    return `${text}${tagSuffix(node, this.#hidden)}${statusNote(node)}`;
  }

  #itemText({ node, depth }: OutlineItem, note = ''): string {
    const indent = OUTLINE_INDENT.repeat(depth);
    return [`${indent}- ${this.#words(node)}${note}`, ...propertyLines(node, indent, this.#hidden)].join('\n');
  }
}

/** When a line was written, and when it was changed after that day. */
function dateNote({ createdAt, updatedAt }: GNode): string {
  if (createdAt === null) return '';

  const created = formatDate(createdAt);
  const edited = updatedAt === null ? created : formatDate(updatedAt);
  return BRIEF_TEXT.written(created, edited === created ? null : edited);
}

function datedNote({ node, depth }: OutlineItem, due: ReadonlyMap<number, string>): string {
  if (depth > 0) return '';

  const day = due.get(node.id);
  return `${dateNote(node)}${day === undefined ? '' : BRIEF_TEXT.reviewDue(day)}`;
}

/** Every block by its own line if that fits, then with what is under it from the top while there is room. */
function otherBlockLines(
  blocks: readonly { closed: BriefLine; open: BriefLine[] }[],
  { limit, omitted }: { limit: number; omitted: number },
): BriefLine[] {
  if (blocks.length === 0) return [];

  const heading = [{ text: `\n${BRIEF_TEXT.otherBlocks}` }];
  const closed = blocks.map((block) => block.closed);
  const room = limit - lengthOf(heading);
  let left = room - lengthOf(closed) - (omitted > 0 ? MORE_NOTE_CHARACTERS : 0);
  if (left < 0) return [...heading, ...cutLines(closed, { limit: room, omitted })];

  const lines = blocks.flatMap((block) => {
    const extra = lengthOf(block.open) - lengthOf([block.closed]);
    if (extra > left) return [block.closed];

    left -= extra;
    return block.open;
  });
  return [...heading, ...lines, ...(omitted > 0 ? [{ text: BRIEF_TEXT.more(omitted) }] : [])];
}

/** The text for one model. `nodes` are the notes that really stand in it. */
export function writeBrief(draft: BriefDraft, hidden: HiddenReferences): ProjectBrief {
  const lines = new BriefWriter(draft, hidden).write();
  return { text: lines.map(({ text }) => text).join('\n'), nodes: lines.flatMap(({ node }) => node ?? []) };
}
