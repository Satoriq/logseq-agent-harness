import { PRACTICE_GRAPH } from '../../practice/practice-constants.ts';
import { childrenOf, storedLinks } from '../../practice/graph-state.ts';
import { flattenPractice, pageUuid } from '../../practice/practice-notes.ts';
import type { GraphState, StateBlock } from '../../practice/graph-state.ts';
import { blockParts, textPart } from '../../work/state-changes.ts';
import type { HarnessLab } from '../harness-lab.ts';
import type { HarnessCheck, HarnessGroup } from '../harness-types.ts';
import { HARNESS_GROUP } from '../harness-constants.ts';
import {
  CHANGE_TEXT,
  CODE_TEXT,
  DEADLINE,
  HASH_TEXT,
  LINES_TEXT,
  LINK_TEXT,
  LONG_TEXT,
  MEMORY_TEXT,
  ODD_TEXT,
  OUTLINE,
  PAGE,
} from './check-constants.ts';
import { editOf, firstOf, lacking, shown, unless } from './check-tools.ts';

/** What the assistant writes arrives in the graph exactly as it was meant. */

const LINK_TARGET = /\[\[([^\]]+)\]\]/u;
const DEADLINE_NAME = /deadline/iu;
const CODE_QUERY = `[:find ?title :in $ ?language :where
  [?block :logseq.property.code/lang ?language]
  [?block :logseq.property.node/display-type :code]
  [?block :block/title ?title]]`;
/** The names of all tags. A new one would be a tag that nobody asked for. */
const TAGS_QUERY = '[:find ?title :where [?tag :block/tags :logseq.class/Tag] [?tag :block/title ?title]]';

/** Writes a text into a note, and reads the note again. */
async function writes(lab: HarnessLab, text: string): Promise<string | null> {
  const { blocks } = await lab.changesBy(() => lab.call('update_blocks', editOf(lab, 'i-rug', text)));
  const [change] = blocks;
  return firstOf(
    unless(blocks.length === 1, `${blocks.length} notes changed`),
    unless(change?.after?.text === text, `it became: ${shown(change?.after?.text ?? 'nothing')}`),
  );
}

/** Logseq keeps the code without its fence, and knows from two facts what it is. */
async function hasTheCode(lab: HarnessLab): Promise<string | null> {
  const facts = JSON.stringify(await lab.place.root.query(PRACTICE_GRAPH, CODE_QUERY, CODE_TEXT.language));
  return unless(facts === JSON.stringify([[CODE_TEXT.code]]), `the code blocks of the graph: ${shown(facts)}`);
}

async function writesCode(lab: HarnessLab): Promise<string | null> {
  await lab.call('update_blocks', editOf(lab, 'i-rug', CODE_TEXT.markdown));
  return hasTheCode(lab);
}

async function addsCode(lab: HarnessLab, markdown: string): Promise<string | null> {
  const { blocks } = await lab.changesBy(() => lab.call('insert_blocks', { page: PAGE.house, markdown }));
  const texts = blocks.flatMap(({ after }) => after?.text ?? []);
  const isOne = unless(texts.length === 1, `${texts.length} new notes: ${shown(texts.join(' / '))}`);
  return firstOf(isOne, await hasTheCode(lab));
}

/** Everything that a note leads to: by a property, a tag or a link. */
const linkedBy = (uuid: string): string => `[:find ?target :where [?note :block/uuid #uuid "${uuid}"]
  [?note _ ?value] [?value :block/uuid ?target]]`;

/** Given only a name, Logseq makes a value that looks like the page and leads nowhere. */
async function putsPageIntoProperty(lab: HarnessLab): Promise<string | null> {
  const repair = lab.notes.pages
    .flatMap(({ blocks }) => flattenPractice(blocks))
    .find(({ properties: { by = PAGE.person } }) => by !== PAGE.person);
  if (!repair) return 'the practice notes have no repair by somebody else';

  const { uuid } = repair;
  await lab.call('update_blocks', { edits: [{ uuid, set_properties: { by: PAGE.person } }] });
  const targets = JSON.stringify(await lab.place.root.query(PRACTICE_GRAPH, linkedBy(uuid)));
  return unless(targets.includes(pageUuid(PAGE.person)), 'the property does not lead to the page');
}

type Added = { blocks: StateBlock[]; pages: string[] };

/** Adds lines at the end of a page. Returns the new blocks and the names of new pages. */
async function adds(lab: HarnessLab, lines: readonly string[]): Promise<Added> {
  const { blocks, pages } = await lab.changesBy(async () => {
    for (const line of lines) await lab.call('insert_blocks', { page: PAGE.house, markdown: `- ${line}` });
  });
  return {
    blocks: blocks.flatMap(({ before, after }) => (before === null && after ? [after] : [])),
    pages: pages.flatMap(({ before, after }) => (before === null && after ? [after.title] : [])),
  };
}

async function addsWithLink(lab: HarnessLab, line: string, stored: string): Promise<string | null> {
  const { blocks, pages } = await adds(lab, [line]);
  return firstOf(
    unless(pages.length === 0, `it made the page ${pages.join(', ')}`),
    unless(blocks[0]?.text === stored, `it became: ${blocks[0]?.text ?? 'nothing'}`),
  );
}

const tagNames = async (lab: HarnessLab): Promise<string> =>
  JSON.stringify(await lab.place.root.query(PRACTICE_GRAPH, TAGS_QUERY));

async function writesHash(lab: HarnessLab): Promise<string | null> {
  const before = await tagNames(lab);
  const finding = await writes(lab, HASH_TEXT);
  return firstOf(finding, unless((await tagNames(lab)).length === before.length, 'it made a new tag'));
}

async function makesOnePage(lab: HarnessLab): Promise<string | null> {
  const { blocks, pages } = await adds(lab, [LINK_TEXT.newPerson, LINK_TEXT.newPersonAgain]);
  const [, target] = LINK_TARGET.exec(blocks[0]?.text ?? '') ?? [];
  return firstOf(
    unless(pages.join() === LINK_TEXT.newName, `new pages: ${pages.join(', ') || 'none'}`),
    unless(blocks.length === 2 && blocks.every(({ text }) => text.includes(`[[${target}]]`)), 'the two links differ'),
  );
}

/** The model does not always know that it has saved something before. */
async function remembersOnce(lab: HarnessLab): Promise<string | null> {
  const memory = { text: MEMORY_TEXT.tea, topic: MEMORY_TEXT.habits };
  await lab.call('remember', memory);
  await lab.call('remember', memory);
  const count = [...(await lab.state()).blocks.values()].filter(({ text }) => text.includes(MEMORY_TEXT.tea)).length;
  return unless(count === 1, `it is there ${count} times`);
}

const textsOf = (blocks: readonly StateBlock[]): string => blocks.map(({ text }) => text).join(' / ');

const below = (state: GraphState, block: StateBlock | undefined): StateBlock[] =>
  block ? childrenOf(state, { page: block.page, parent: block.uuid }) : [];

/** Adds an outline of three levels right after a note that others follow. */
async function keepsTheOutline(lab: HarnessLab): Promise<string | null> {
  const place = { parent_uuid: lab.id('i-lamp'), position: 'after' };
  await lab.call('insert_blocks', { ...place, markdown: OUTLINE });
  const state = await lab.state();
  const lamp = state.blocks.get(lab.id('i-lamp'));
  if (!lamp) return 'the note before it is gone';

  const siblings = childrenOf(state, lamp);
  const [one, four] = siblings.slice(lamp.position + 1);
  const [two] = below(state, one);
  const found = [one, four, two, below(state, two)[0]].map((block) => block?.text ?? 'nothing').join(' / ');
  return unless(found === 'One / Four / Two / Three', `after the note: ${textsOf(siblings)}; found ${found}`);
}

async function changesOnlyTheText(lab: HarnessLab): Promise<string | null> {
  const edit = editOf(lab, 'k-t-insurance', CHANGE_TEXT.shorter);
  const { blocks, pages } = await lab.changesBy(() => lab.call('update_blocks', edit));
  const parts = blocks.flatMap(blockParts);
  const wanted = textPart(lab.id('k-t-insurance'));
  return unless(pages.length === 0 && parts.join() === wanted, `changed: ${parts.join(', ')}`);
}

async function setsDeadlines(lab: HarnessLab): Promise<string | null> {
  const edits = [
    { uuid: lab.id('n-tap'), set_properties: { deadline: DEADLINE.day } },
    { uuid: lab.id('n-barrel-paint'), set_properties: { deadline: DEADLINE.time } },
  ];
  await lab.call('update_blocks', { edits });
  const [day, time] = [await lab.block('n-tap'), await lab.block('n-barrel-paint')].map(
    (block) => block?.properties.deadline,
  );
  return unless(day === DEADLINE.day && time === DEADLINE.time, `${day} and ${time}`);
}

const TEXTS: readonly HarnessCheck[] = [
  { id: 'odd-marks', says: 'Quotes, signs and emoji arrive as they are', run: (lab) => writes(lab, ODD_TEXT) },
  { id: 'number-signs', says: 'A # before a number makes no tag', run: writesHash },
  { id: 'several-lines', says: 'A text of several lines stays one note', run: (lab) => writes(lab, LINES_TEXT) },
  { id: 'code-block', says: 'A block of code becomes a code block of Logseq, with its language', run: writesCode },
  {
    id: 'added-code',
    says: 'A block of code in an outline becomes one note',
    run: (lab) => addsCode(lab, CODE_TEXT.inOutline),
  },
  {
    id: 'added-bare-code',
    says: 'A block of code without a dash before it becomes one note too',
    run: (lab) => addsCode(lab, CODE_TEXT.markdown),
  },
  { id: 'long-text', says: 'A text of 12,000 characters arrives whole', run: (lab) => writes(lab, LONG_TEXT) },
];

const LINKS: readonly HarnessCheck[] = [
  {
    id: 'real-link',
    says: 'A link in brackets leads to the page that is there',
    run: (lab) => addsWithLink(lab, LINK_TEXT.person, storedLinks(LINK_TEXT.person)),
  },
  {
    id: 'link-in-other-case',
    says: 'A link in small letters leads to the same page and makes no second one',
    run: (lab) => addsWithLink(lab, LINK_TEXT.otherCase, storedLinks('Water the [[Garden]] today')),
  },
  { id: 'new-name-once', says: 'Two links to a new name make one page', run: makesOnePage },
];

const PLACES: readonly HarnessCheck[] = [
  { id: 'outline-in-place', says: 'An outline lands right after its note, with its levels', run: keepsTheOutline },
  {
    id: 'only-the-text',
    says: 'A new text leaves the status, the dates, the tags and the lines below alone',
    run: changesOnlyTheText,
  },
  {
    id: 'page-in-a-property',
    says: 'A property that holds a page leads to that page',
    run: putsPageIntoProperty,
  },
  { id: 'right-day', says: 'A deadline is on the day and at the time that was given', run: setsDeadlines },
  { id: 'memory-once', says: 'What is in the memory already is not saved a second time', run: remembersOnce },
  {
    id: 'wrong-choice',
    says: 'A status that does not exist is refused with the ones that do',
    run: async (lab) => {
      const edits = [{ uuid: lab.id('n-tap'), set_properties: { status: 'Finished' } }];
      return lacking(await lab.call('update_blocks', { edits }), ['Todo', 'Doing', 'Done']);
    },
  },
  {
    id: 'unknown-property',
    says: 'A property that does not exist is refused with the name of one that fits',
    run: async (lab) => {
      const edits = [{ uuid: lab.id('n-tap'), set_properties: { due: DEADLINE.day } }];
      const result = await lab.call('update_blocks', { edits });
      return unless(DEADLINE_NAME.test(result), `the model heard: ${shown(result)}`);
    },
  },
];

export const WRITING_CHECKS: HarnessGroup = { name: HARNESS_GROUP.writing, checks: [...TEXTS, ...LINKS, ...PLACES] };
