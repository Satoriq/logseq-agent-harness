import { AI_PAGES } from '../../../core/src/contracts/chat-memory.ts';
import { chainOf } from '../../../core/src/graph/graph-entities.ts';
import type { GNode } from '../../../core/src/graph/graph-entities.ts';
import { LINE_BREAK, WHITESPACE_RUN } from '../../../core/src/shared/text-patterns.ts';
import { truncate } from '../../../core/src/shared/text-format.ts';
import type { HiddenReferences } from '../../../core/src/tools/block-text.ts';
import {
  GraphReadCollector,
  hiddenRefTargets,
  propertyLines,
  statusNote,
  titleOf,
} from '../../../core/src/tools/graph-read-rendering.ts';
import { fingerprint } from '../tools/graph-write-tools/import-ledger.ts';
import type { Note, NoteDeps } from './note-list.ts';
import type { NoteReader } from './investigation-types.ts';

/** One numbered line that a model can quote. The number stands for the block, so a model never handles ids. */
export type NoteLine = { uuid: string; text: string; fingerprint: string };
export type NoteText = { text: string; lines: NoteLine[] };

const MAX_LINE_CHARACTERS = 20_000;
const MAX_PATH_PART_CHARACTERS = 200;
const MIN_QUOTE_CHARACTERS = 8;
const PATH_SEPARATOR = ' > ';
const DEPTH_MARK = '· ';
const CURLY_QUOTES = /[“”„«»]/gu;
const CURLY_APOSTROPHES = /[‘’]/gu;

function inOneLine(text: string): string {
  return text.replace(LINE_BREAK, ' ').replace(WHITESPACE_RUN, ' ').trim();
}

/** Models change quote marks and spaces. The words have to be the same. */
function comparable(text: string): string {
  return inOneLine(text).replace(CURLY_QUOTES, '"').replace(CURLY_APOSTROPHES, "'").toLowerCase();
}

export function isQuoted(line: NoteLine | undefined, quote: string): boolean {
  if (!line) return false;

  const [text, words] = [comparable(line.text), comparable(quote)];
  return words !== '' && (text === words || (words.length >= MIN_QUOTE_CHARACTERS && text.includes(words)));
}

function lineText(node: GNode, hidden: HiddenReferences, maximum = MAX_LINE_CHARACTERS): string {
  return truncate(inOneLine(titleOf(node, hidden)), maximum);
}

/**
 * The notes as this model may see them now. They were listed some time ago, so each block is read again: one
 * that was made private or deleted since then is left out.
 */
export async function readNoteText(
  dependencies: NoteDeps,
  notes: readonly Note[],
  { locality, limit }: Pick<NoteReader, 'locality' | 'limit'>,
): Promise<NoteText> {
  const collector = new GraphReadCollector(dependencies.policy, locality, { limit, withheldPages: AI_PAGES });
  const found = await dependencies.reader.byUuids(notes.flatMap(({ uuids }) => uuids));
  const visible = found.filter((node) => collector.canOpen(node, chainOf(node)));
  const byUuid = new Map(visible.map((node) => [node.uuid?.toLowerCase(), node]));
  const hidden = await hiddenRefTargets({ ...dependencies, propertyMode: 'values' }, collector, visible);
  const lines: NoteLine[] = [];
  const texts: string[] = [];

  for (const { uuids } of notes) {
    const nodes = uuids.flatMap((uuid) => byUuid.get(uuid) ?? []);
    const [first] = nodes;
    if (!first) continue;

    const above = chainOf(first);
    const path = collector.pathInLimit(above).toReversed();
    texts.push(`Note: ${path.map((node) => lineText(node, hidden, MAX_PATH_PART_CHARACTERS)).join(PATH_SEPARATOR)}`);

    for (const node of nodes) {
      const text = lineText(node, hidden);
      lines.push({ uuid: (node.uuid as string).toLowerCase(), text, fingerprint: fingerprint(node.title) });
      const depth = DEPTH_MARK.repeat(Math.max(0, chainOf(node).length - above.length));
      const facts = propertyLines(node, '', hidden).map((fact) => ` | ${fact.trim()}`);
      texts.push(`[${lines.length}] ${depth}${text}${statusNote(node)}${facts.join('')}`);
    }
  }

  return { text: texts.join('\n'), lines };
}
