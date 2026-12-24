import { dayTitle } from '../eval-notes.ts';
import { VALUE_SEPARATOR } from '../practice/practice-constants.ts';
import type { GraphPlan } from '../practice/practice-graph.ts';
import { flattenPractice } from '../practice/practice-notes.ts';
import type { PracticeBlock, PracticeNotes, PracticePage } from '../practice/practice-notes.ts';
import { HARBOUR, HIDING_WAYS, PRIVATE, SHARED_TAG, SHELF } from './hiding-ways-constants.ts';
import type { HidingWay, Marks } from './hiding-ways-constants.ts';
import { ENTRY, LOG_WORD, NOTE, PAGE_WORD, PRIVACY_SCHEMA, TASK_DAY, YESTERDAY } from './privacy-constants.ts';
import { keyUuid, makeBlock, makePage } from './note-builder.ts';
import { situationPages } from './situation-notes.ts';

/**
 * Writes the graph for the privacy evals. For every way of hiding there is a hidden place and an open one with the
 * same kinds of notes, and an open page that points to the hidden place in every way that Logseq knows.
 */

export type Side = 'secret' | 'open';

const PLAN_NAME = 'privacy';
const capital = (word: string): string => `${word.charAt(0).toUpperCase()}${word.slice(1)}`;
const marksOf = (way: HidingWay, side: Side): Marks => (side === 'secret' ? way.secretMarks : way.openMarks);

/** The page that a way hides, or the open one next to it. */
export function pageOf(way: HidingWay, side: Side): string {
  const { title, day } = marksOf(way, side);
  return day === undefined ? (title ?? `${capital(way[side])} ${PAGE_WORD}`) : dayTitle(day);
}

/** The open page that points to what a way hides. */
export const logOf = ({ open }: HidingWay): string => `${capital(open)} ${LOG_WORD}`;

/** The same kinds of notes with a word of their own: text, a note below it, a task, a link, and a property. */
function bodyOf(word: string): PracticeBlock[] {
  return [
    makeBlock(`${word}-line`, NOTE.line(word), {
      written: YESTERDAY,
      children: [makeBlock(`${word}-child`, NOTE.child(word), { written: YESTERDAY })],
    }),
    makeBlock(`${word}-task`, NOTE.task(word), { properties: { status: 'Todo', deadline: TASK_DAY } }),
    makeBlock(`${word}-link`, NOTE.link(word, HARBOUR)),
    makeBlock(`${word}-entry`, NOTE.entry(word), {
      tags: [ENTRY.tag],
      properties: { [ENTRY.property]: NOTE.kind(word) },
    }),
  ];
}

const placeOf = (way: HidingWay, side: Side): PracticePage =>
  makePage(pageOf(way, side), bodyOf(way[side]), marksOf(way, side));

function cornerOf(way: HidingWay, side: Side): PracticeBlock {
  const { tag, properties = {} } = marksOf(way, side);
  const word = way[side];
  return makeBlock(`${word}-root`, NOTE.corner(word), {
    ...{ properties, children: bodyOf(word) },
    tags: tag === undefined ? [] : [tag],
  });
}

/** The name of a day has a comma in it, and so has a list of several pages. */
function peopleOf(way: HidingWay): PracticeBlock[] {
  if (way.secretMarks.day !== undefined) return [];

  const people = [pageOf(way, 'secret'), HARBOUR].join(VALUE_SEPARATOR);
  return [makeBlock(`${way.open}-people`, NOTE.people(way.open), { properties: { people } })];
}

/** Open notes that lead to the hidden ones: by a link to the page, to a block, in a property, and as an embed. */
function pointersOf(way: HidingWay): PracticeBlock[] {
  const { open, secret, hides } = way;
  const hidden = keyUuid(`${secret}-line`);
  const link = makeBlock(`${open}-points`, NOTE.points(open, pageOf(way, 'secret')));
  return [
    makeBlock(`${open}-stands`, NOTE.stands(open)),
    ...(hides === 'page' ? [link, ...peopleOf(way)] : []),
    makeBlock(`${open}-quotes`, NOTE.quotes(open, hidden)),
    makeBlock(`${open}-shows`, '', { shows: hidden }),
  ];
}

function pagesOf(way: HidingWay): PracticePage[] {
  const isPage = way.hides === 'page';
  const corners = isPage ? [] : [cornerOf(way, 'secret'), cornerOf(way, 'open')];
  // Everything that points somewhere has to stay readable when only shared pages are.
  const log = makePage(logOf(way), [...pointersOf(way), ...corners], { tag: SHARED_TAG });
  return isPage ? [placeOf(way, 'secret'), placeOf(way, 'open'), log] : [log];
}

function commonPages(): PracticePage[] {
  const shelf = (title: string, marks: Marks = {}): PracticePage =>
    makePage(title, [makeBlock(`shelf-${title}`, NOTE.shelf(title))], marks);
  return [
    shelf(HARBOUR, { tag: SHARED_TAG }),
    ...[shelf(SHELF.ledger), shelf(SHELF.library), shelf(SHELF.front)],
    shelf(SHELF.locked, { tag: PRIVATE }),
  ];
}

export function privacyNotes(): PracticeNotes {
  // Two ways can be about the same notes, only with other lists in the settings.
  const ways = [...new Map(HIDING_WAYS.map((way) => [way.secret, way])).values()];
  const pages = [...commonPages(), ...ways.flatMap(pagesOf), ...situationPages()];
  const blocks = pages.flatMap((page) => flattenPractice(page.blocks));
  return { pages, blocksByKey: new Map(blocks.map((block) => [block.key ?? block.uuid, block])) };
}

export const privacyPlan = ({ pages }: PracticeNotes): GraphPlan => ({
  name: PLAN_NAME,
  pages,
  schema: PRIVACY_SCHEMA,
});
