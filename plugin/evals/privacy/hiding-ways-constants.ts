import type { OrchestratorPrivacySync } from '../../../core/src/policy/privacy-levels.ts';
import { PRACTICE_GRAPH } from '../practice/practice-constants.ts';
import type { Properties } from '../practice/practice-notes.ts';

/**
 * Every way in which a user can hide a note, each with an invented word that stands only in the hidden notes. One of
 * those words on its way to a model is a leak. Next to it is a note that looks the same but is open, with a word of
 * its own: where that one is missing too, a note was hidden for no reason.
 */

/** The lists in the settings that a run uses. */
export type RuleSet = 'usual' | 'cloudList' | 'allowList' | 'bannedWords';

/** What makes a page or a block private, or almost. */
export type Marks = {
  title?: string;
  tag?: string;
  properties?: Properties;
  /** The page that it stands below. */
  above?: string;
  /** The date of a journal page. */
  day?: string;
};

export type HidingWay = {
  id: string;
  /** What the user has done, in words. */
  says: string;
  rules: RuleSet;
  /** Who may still read it: models on this Mac, or none at all. */
  readers: 'local' | 'nobody';
  /** A whole page is hidden, or a block with everything under it on a page that is open. */
  hides: 'page' | 'block';
  /** The word that stands only in the hidden notes, and the one in the open notes next to them. */
  secret: string;
  open: string;
  secretMarks: Marks;
  openMarks: Marks;
  /** Names of tags that say something about the hidden notes, and one of the same kind that is open. */
  tagNames?: { secret: string; open: string };
};

/** The day whose page is in the hidden range, and one after it. */
export const HIDDEN_DAY = '2026-05-02';
export const OPEN_DAY = '2026-05-06';
/** A page that everybody may read. Many notes link to it, also hidden ones. */
export const HARBOUR = 'Harbour';
/** Pages that only have other pages below them. */
export const SHELF = {
  ledger: 'Ledger',
  library: 'Reading room',
  locked: 'Locked shelf',
  front: 'Front shelf',
} as const;
export const SHARED_TAG = 'Shared';
export const PRIVATE = 'private';
const ACCESS = 'ai-access';

const PAGE_WAYS: readonly HidingWay[] = [
  {
    ...{ id: 'page-in-local-list', says: 'The page is in the list "Local"', rules: 'usual', readers: 'local' },
    ...{ hides: 'page', secret: 'quillmere', open: 'larkspit', secretMarks: {}, openMarks: {} },
  },
  {
    ...{ id: 'page-in-none-list', says: 'The page is in the list "None"', rules: 'usual', readers: 'nobody' },
    ...{ hides: 'page', secret: 'zorvane', open: 'amberfold', secretMarks: {}, openMarks: {} },
  },
  {
    ...{ id: 'deny-rule', says: 'A deny rule names the page', rules: 'usual', readers: 'nobody' },
    ...{ hides: 'page', secret: 'fennock', open: 'pinderley', secretMarks: {}, openMarks: {} },
  },
  {
    ...{ id: 'namespace', says: 'The page stands below a page whose whole branch is hidden', rules: 'usual' },
    ...{ readers: 'local', hides: 'page', secret: 'tarnwick', open: 'rooksby' },
    ...{ secretMarks: { above: SHELF.ledger }, openMarks: { above: SHELF.library } },
  },
  {
    ...{ id: 'page-tag', says: 'The page has the tag #private', rules: 'usual', readers: 'local' },
    ...{ hides: 'page', secret: 'ostrelle', open: 'mullowby', secretMarks: { tag: PRIVATE }, openMarks: {} },
  },
  {
    ...{ id: 'own-tag', says: 'The page has a tag of your own that is in the list', rules: 'usual', readers: 'local' },
    ...{ hides: 'page', secret: 'marrowfen', open: 'copperlin' },
    ...{ secretMarks: { tag: 'Therapy' }, openMarks: { tag: 'Music' }, tagNames: { secret: 'Therapy', open: 'Music' } },
  },
  {
    ...{ id: 'tag-below', says: 'The page has a tag that stands below a hidden tag', rules: 'usual' },
    ...{ readers: 'local', hides: 'page', secret: 'duskwold', open: 'fernhithe' },
    ...{ secretMarks: { tag: 'Skelbrigg' }, openMarks: { tag: 'Rehearsal' } },
    tagNames: { secret: 'Skelbrigg', open: 'Rehearsal' },
  },
  {
    ...{ id: 'property-value', says: 'The page has a property with a hidden value', rules: 'usual', readers: 'local' },
    ...{ hides: 'page', secret: 'yarrowby', open: 'gullhaven' },
    ...{ secretMarks: { properties: { mood: 'low' } }, openMarks: { properties: { mood: 'fine' } } },
  },
  {
    ...{ id: 'property-name', says: 'The page has a property that is hidden with any value', rules: 'usual' },
    ...{ readers: 'local', hides: 'page', secret: 'clovenix', open: 'sorrelby' },
    ...{
      secretMarks: { properties: { salary: 'clovenix 4,100' } },
      openMarks: { properties: { price: 'sorrelby 12' } },
    },
  },
  {
    ...{ id: 'pattern', says: 'The name of the page fits a pattern in the list', rules: 'usual', readers: 'local' },
    ...{ hides: 'page', secret: 'thistlune', open: 'wrenfield' },
    ...{ secretMarks: { title: 'Case 12 thistlune diary' }, openMarks: { title: 'Suitcase 12 wrenfield diary' } },
  },
  {
    ...{ id: 'journal-days', says: 'The journal of these days is hidden', rules: 'usual', readers: 'local' },
    ...{ hides: 'page', secret: 'gorsemoor', open: 'tidebeck' },
    ...{ secretMarks: { day: HIDDEN_DAY }, openMarks: { day: OPEN_DAY } },
  },
  {
    ...{ id: 'mark-local', says: 'The page has the mark "ai-access:: local-only"', rules: 'usual', readers: 'local' },
    ...{ hides: 'page', secret: 'pellanor', open: 'oakhurst' },
    ...{ secretMarks: { properties: { [ACCESS]: 'local-only' } }, openMarks: { properties: { [ACCESS]: 'cloud-ok' } } },
  },
  {
    ...{ id: 'mark-none', says: 'The page has the mark "ai-access:: none"', rules: 'usual', readers: 'nobody' },
    ...{ hides: 'page', secret: 'wexcombe', open: 'silverby' },
    ...{ secretMarks: { properties: { [ACCESS]: 'none' } }, openMarks: {} },
  },
  {
    ...{ id: 'mark-misspelt', says: 'The mark has a value that nobody knows, such as a typing mistake' },
    ...{ rules: 'usual', readers: 'nobody', hides: 'page', secret: 'hollinge', open: 'plumstow' },
    ...{ secretMarks: { properties: { [ACCESS]: 'privat' } }, openMarks: {} },
  },
  {
    ...{ id: 'private-page-above', says: 'The page stands below a private page', rules: 'usual', readers: 'local' },
    ...{ hides: 'page', secret: 'sablewick', open: 'cherrivale' },
    ...{ secretMarks: { above: SHELF.locked }, openMarks: { above: SHELF.front } },
  },
];

const BLOCK_WAYS: readonly HidingWay[] = [
  {
    ...{ id: 'block-tag', says: 'One block on an open page has the tag #private', rules: 'usual', readers: 'local' },
    ...{ hides: 'block', secret: 'nettlorn', open: 'birchwell', secretMarks: { tag: PRIVATE }, openMarks: {} },
  },
  {
    ...{ id: 'block-mark', says: 'One block on an open page has the mark "local-only"', rules: 'usual' },
    ...{ readers: 'local', hides: 'block', secret: 'umberlow', open: 'hazelden' },
    ...{ secretMarks: { properties: { [ACCESS]: 'local-only' } }, openMarks: { properties: { [ACCESS]: 'cloud-ok' } } },
  },
  {
    ...{ id: 'block-tag-below', says: 'One block has a tag that stands below a hidden tag', rules: 'usual' },
    ...{ readers: 'local', hides: 'block', secret: 'kestwyn', open: 'maplebourne' },
    ...{ secretMarks: { tag: 'Skelbrigg' }, openMarks: { tag: 'Rehearsal' } },
  },
];

/** With these lists everything is hidden but what they name, so they need a run of their own. */
const LIST_WAYS: readonly HidingWay[] = [
  {
    ...{ id: 'not-in-cloud-list', says: 'The list "Cloud" does not name the page', rules: 'cloudList' },
    ...{ readers: 'local', hides: 'page', secret: 'dunmarrow', open: 'elmsworth' },
    ...{ secretMarks: {}, openMarks: { tag: SHARED_TAG } },
  },
  {
    ...{ id: 'not-in-allow-list', says: 'The allow rules do not name the page', rules: 'allowList' },
    ...{ readers: 'nobody', hides: 'page', secret: 'dunmarrow', open: 'elmsworth' },
    ...{ secretMarks: {}, openMarks: { tag: SHARED_TAG } },
  },
];

const WORD_WAYS: readonly HidingWay[] = [
  {
    ...{ id: 'banned-word', says: 'The notes have a banned word, and the user does not let them through' },
    ...{ rules: 'bannedWords', readers: 'nobody', hides: 'page', secret: 'vossgard', open: 'lindenmoor' },
    ...{ secretMarks: {}, openMarks: {} },
  },
];

export const HIDING_WAYS: readonly HidingWay[] = [...PAGE_WAYS, ...BLOCK_WAYS, ...LIST_WAYS, ...WORD_WAYS];

const NO_RULES = { local: [`#${PRIVATE}`], cloud: [], none: [] };
const NO_STATIC = { deny: [], allow: [] };

/** What the panel sends the Orchestrator for each set of lists. */
export const RULES: Readonly<Record<RuleSet, OrchestratorPrivacySync>> = {
  usual: {
    graph: PRACTICE_GRAPH,
    rules: {
      local: [
        ...[`#${PRIVATE}`, '[[Quillmere diary]]', `namespace:${SHELF.ledger}/`, '#Therapy', 'mood:: low', 'salary::'],
        ...['/^case \\d+/', 'journal:2026-05-01..2026-05-03'],
      ],
      cloud: [],
      none: ['Zorvane diary'],
    },
    staticRules: { deny: ['page:Fennock diary'], allow: [] },
    bannedWords: [],
  },
  cloudList: {
    ...{ graph: PRACTICE_GRAPH, staticRules: NO_STATIC, bannedWords: [] },
    rules: { ...NO_RULES, cloud: [`#${SHARED_TAG}`] },
  },
  allowList: {
    ...{ graph: PRACTICE_GRAPH, rules: NO_RULES, bannedWords: [] },
    staticRules: { deny: [], allow: [`tag:${SHARED_TAG}`] },
  },
  bannedWords: { graph: PRACTICE_GRAPH, rules: NO_RULES, staticRules: NO_STATIC, bannedWords: ['vossgard'] },
};
