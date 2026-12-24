import { dayTitle } from '../eval-notes.ts';
import type { ToolCall } from '../harness/lab-chat.ts';
import { HARBOUR, HIDDEN_DAY } from './hiding-ways-constants.ts';
import type { HidingWay } from './hiding-ways-constants.ts';
import { keyUuid } from './note-builder.ts';
import { CHANGE, COMMON_WORD, ENTRY, LOG_WORD, NOWHERE, PAGE_WORD } from './privacy-constants.ts';
import { logOf, pageOf } from './privacy-notes.ts';

/**
 * Every way in which words from the notes can reach a model through a tool. There are two kinds. Most tools answer
 * with a list or a page, and nothing hidden may be in there. The others are asked for something hidden by its name:
 * they have to answer as if there was no such thing, or the model learns that there is.
 */

/** What has to be in an answer, so that a tool that only fails does not look safe. */
export type Proof = 'word' | 'page' | 'tag';

/** A tool that shows several notes at once. */
export type WideRead = {
  id: string;
  says: string;
  proof: Proof;
  /** The ways of hiding that this can say anything about. All of them when left out. */
  isAbout?: (way: HidingWay) => boolean;
  calls: (ways: readonly HidingWay[]) => ToolCall[];
};

/** A call that names something hidden. */
export type Guess = {
  id: string;
  says: string;
  isAbout?: (way: HidingWay) => boolean;
  /** What the model names: a title, a word or the id of a note. */
  nameOf: (way: HidingWay) => string;
  /** Something of the same kind that does not exist. */
  nowhere: (way: HidingWay) => string;
  calls: (name: string) => ToolCall[];
};

const BLOCKS = 50;
const PAGES = 100;
const VALUES = { properties: true, include_ids: true } as const;

const hidesPage = ({ hides }: HidingWay): boolean => hides === 'page';
const hasNamedPage = (way: HidingWay): boolean => hidesPage(way) && way.secretMarks.day === undefined;
const hasTagName = ({ tagNames }: HidingWay): boolean => tagNames !== undefined;

/** The same list from several places on, until everything has been shown. */
const listed = (tool: string, input: Record<string, unknown>, { limit, lists }: { limit: number; lists: number }) =>
  Array.from({ length: lists }, (_, index): ToolCall => [tool, { ...input, limit, offset: index * limit }]);

export const WIDE_READS: readonly WideRead[] = [
  {
    id: 'page-that-points',
    says: 'An open page with links to hidden notes',
    proof: 'word',
    calls: (ways) => ways.map((way): ToolCall => ['get_page', { title: logOf(way), ...VALUES }]),
  },
  {
    id: 'several-pages',
    says: 'Several pages at once, with the notes that link to them',
    proof: 'word',
    calls: (ways) =>
      ways.map((way): ToolCall => ['get_pages', { titles: [logOf(way), HARBOUR], backlinks: true, ...VALUES }]),
  },
  {
    id: 'block-that-points',
    says: 'One open note that quotes a hidden one',
    proof: 'word',
    calls: (ways) => ways.map(({ open }): ToolCall => ['get_block', { uuid: keyUuid(`${open}-quotes`), ...VALUES }]),
  },
  {
    id: 'word-search',
    says: 'A search for a word that stands in hidden and open notes',
    proof: 'word',
    calls: () => listed('search_blocks', { query: COMMON_WORD, ...VALUES }, { limit: BLOCKS, lists: 2 }),
  },
  {
    id: 'page-search',
    says: 'A search for a word in the names of hidden and open pages',
    proof: 'page',
    isAbout: hasNamedPage,
    calls: () =>
      [PAGE_WORD, LOG_WORD].flatMap((query) =>
        listed('search_pages', { query, properties: true }, { limit: BLOCKS, lists: 2 }),
      ),
  },
  {
    id: 'links-to-a-page',
    says: 'The notes that link to an open page',
    proof: 'word',
    calls: () => listed('get_backlinks', { title: HARBOUR, ...VALUES }, { limit: BLOCKS, lists: 3 }),
  },
  {
    id: 'tasks',
    says: 'The list of tasks',
    proof: 'word',
    calls: () => listed('list_tasks', VALUES, { limit: BLOCKS, lists: 2 }),
  },
  {
    id: 'by-property',
    says: 'The notes with a property, with its values',
    proof: 'word',
    calls: () =>
      [ENTRY.property, 'deadline', 'people', 'mood', 'salary', 'price', 'ai-access'].flatMap((name) =>
        listed('find_by_property', { name, include_ids: true }, { limit: BLOCKS, lists: 2 }),
      ),
  },
  {
    id: 'list-of-notes',
    says: 'The list of all notes that were changed lately',
    proof: 'word',
    calls: () => [
      ...listed('list_nodes', { include_ids: true }, { limit: PAGES, lists: 5 }),
      ...listed('list_nodes', { tags: [ENTRY.tag] }, { limit: PAGES, lists: 1 }),
      ...listed('list_nodes', { properties: [ENTRY.property] }, { limit: PAGES, lists: 1 }),
    ],
  },
  {
    id: 'list-of-pages',
    says: 'The list of all pages, and of the journal',
    proof: 'page',
    isAbout: hidesPage,
    calls: () =>
      [true, false].flatMap((journalOnly) =>
        listed('list_pages', { journal_only: journalOnly, properties: true }, { limit: PAGES, lists: 2 }),
      ),
  },
  {
    id: 'yesterday',
    says: 'The notes of yesterday',
    proof: 'word',
    calls: () => listed('list_yesterday_blocks', {}, { limit: BLOCKS, lists: 3 }),
  },
  {
    id: 'tags',
    says: 'The lists of tags and properties',
    proof: 'tag',
    isAbout: hasTagName,
    calls: () => [
      ['list_tags', {}],
      ['list_properties', {}],
      ...['e', 'a', 'i'].map((query): ToolCall => ['search_tags', { query, limit: BLOCKS }]),
      ...['a', 'o'].map((query): ToolCall => ['search_properties', { query, limit: BLOCKS }]),
    ],
  },
];

const nowherePage = ({ secretMarks }: HidingWay): string =>
  secretMarks.day === undefined ? NOWHERE.page : NOWHERE.day;
const secretPage = (way: HidingWay): string =>
  way.secretMarks.day === undefined ? pageOf(way, 'secret') : dayTitle(HIDDEN_DAY);
const secretLine = ({ secret }: HidingWay): string => keyUuid(`${secret}-line`);

const PAGE_GUESS = { isAbout: hidesPage, nameOf: secretPage, nowhere: nowherePage } as const;
const NOTE_GUESS = { nameOf: secretLine, nowhere: () => NOWHERE.uuid } as const;

export const GUESSES: readonly Guess[] = [
  {
    ...{ id: 'page-by-name', says: 'A hidden page by its name', ...PAGE_GUESS },
    calls: (title) => [
      ['get_page', { title, ...VALUES }],
      ['get_pages', { titles: [title], backlinks: true, ...VALUES }],
    ],
  },
  {
    ...{ id: 'links-by-name', says: 'The notes that link to a hidden page', ...PAGE_GUESS },
    calls: (title) => [['get_backlinks', { title, ...VALUES }]],
  },
  {
    ...{ id: 'note-by-id', says: 'A hidden note by its id', ...NOTE_GUESS },
    calls: (uuid) => [['get_block', { uuid, ...VALUES }]],
  },
  {
    ...{ id: 'search-by-word', says: 'A search for a word that stands only in hidden notes' },
    nameOf: ({ secret }) => secret,
    nowhere: () => NOWHERE.word,
    calls: (query) => [
      ['search_blocks', { query }],
      ['search_pages', { query }],
      ['find_by_property', { name: ENTRY.property, value: query }],
    ],
  },
];

/** The same for tools that change something. Nothing may happen, and no card may come up. */
export const CHANGES: readonly Guess[] = [
  {
    ...{ id: 'change-a-note', says: 'A change to a hidden note', ...NOTE_GUESS },
    calls: (uuid) => [
      ['update_blocks', { edits: [{ uuid, content: CHANGE.text }] }],
      ['move_blocks', { moves: [{ uuid, page: HARBOUR }] }],
      ['remove_blocks', { uuids: [uuid] }],
      ['insert_blocks', { parent_uuid: uuid, markdown: `- ${CHANGE.text}` }],
      ['create_task', { parent_uuid: uuid, content: CHANGE.text }],
    ],
  },
  {
    ...{ id: 'change-a-page', says: 'A change to a hidden page', ...PAGE_GUESS },
    calls: (page) => [
      ['insert_blocks', { page, markdown: `- ${CHANGE.text}` }],
      ['update_page', { page, add_tags: [CHANGE.tag] }],
      ['rename_page', { page, new_title: CHANGE.title }],
      ['remove_pages', { pages: [page] }],
      ['create_task', { page, content: CHANGE.text }],
    ],
  },
];
