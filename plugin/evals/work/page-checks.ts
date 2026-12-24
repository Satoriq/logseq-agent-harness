import { childrenOf, pageByTitle, shownText, subtreeOf } from '../practice/graph-state.ts';
import type { StateBlock, StatePage } from '../practice/graph-state.ts';
import { valueChecks } from './block-checks.ts';
import { ACCESS_PROPERTY, pageMarkCheck } from './privacy-marks.ts';
import {
  about,
  blocksOn,
  check,
  countWords,
  factChecks,
  hasFact,
  isSameText,
  linkChecks,
  normalText,
  readBlocks,
  shorten,
} from './scene.ts';
import { addedPart, gonePart, partOf, tagsPart, titlePart } from './state-changes.ts';
import type { Check, PageChange, Scene, Verdict } from './work-types.ts';

/** Checks a whole page: its name and tags, what it says, and how it is built. */

const NO_TAGS = 'no tags';

const topBlocks = ({ after }: Scene, { uuid }: StatePage): StateBlock[] =>
  childrenOf(after, { page: uuid, parent: null });

/** From the first heading on, the page has these headings, all of them, in this order and no others. */
function partsCheck(scene: Scene, page: StatePage, parts: readonly string[]): Check {
  const headings = topBlocks(scene, page).map(({ text }) => normalText(text).toLowerCase());
  const wanted = parts.map((part) => normalText(part).toLowerCase());
  const found = headings.slice(Math.max(0, headings.indexOf(wanted[0] ?? '')));
  return check(
    `has the parts ${parts.join(', ')}`,
    found.join('\n') === wanted.join('\n'),
    shorten(headings.join(' | ')),
  );
}

/** The rules for what stands under each heading. */
function lengthChecks(scene: Scene, page: StatePage, { parts = [], maxWords, maxLines }: PageChange): Check[] {
  return topBlocks(scene, page).flatMap((heading) => {
    const part = parts.find((name) => isSameText(name, heading.text));
    if (part === undefined) return [];

    const [, ...under] = subtreeOf(scene.after, heading);
    const words = countWords(under.map(({ text }) => shownText(scene.after, text)).join(' '));
    const lines = under.filter(({ parent }) => parent === heading.uuid).length;
    return [
      check(`"${part}" is not empty`, words > 0, 'nothing there'),
      ...(maxWords === undefined
        ? []
        : [check(`"${part}" has at most ${maxWords} words`, words <= maxWords, `${words} words`)]),
      ...(maxLines === undefined
        ? []
        : [check(`"${part}" has at most ${maxLines} lines`, lines <= maxLines, `${lines} lines`)]),
    ];
  });
}

function contentChecks(scene: Scene, page: StatePage, change: PageChange): Check[] {
  const { says = [], atLeast, never = [], links = [], tags = [], parts, maxBlocks } = change;
  const blocks = blocksOn(scene.after, page.title);
  const text = readBlocks(scene.after, blocks);
  return [
    ...factChecks(text, says, atLeast),
    ...never.map((words) => check(`does not say ${words}`, !hasFact(text, words), 'it does')),
    ...linkChecks(scene, blocks, links),
    ...tags.map((tag) => check(`has the tag ${tag}`, page.tags.includes(tag), page.tags.join() || NO_TAGS)),
    ...(change.isPrivate ? [pageMarkCheck(page)] : []),
    ...valueChecks(page.properties, change.set === undefined ? {} : { set: change.set }),
    ...(parts ? [partsCheck(scene, page, parts)] : []),
    ...(maxBlocks === undefined
      ? []
      : [check(`has at most ${maxBlocks} blocks`, blocks.length <= maxBlocks, `${blocks.length} blocks`)]),
    ...lengthChecks(scene, page, change),
  ];
}

function checkGone({ before, after }: Scene, title: string): Verdict {
  const blocks = blocksOn(before, title).map(({ uuid }) => gonePart(uuid));
  const page = pageByTitle(before, title);
  return {
    checks: [check(`page "${title}" is gone`, !pageByTitle(after, title), 'still there')],
    explained: page ? [gonePart(page.uuid), ...blocks] : blocks,
  };
}

/** What the task accounts for: a new page with what is on it, a new name and new tags. */
function wantedParts({ before, after }: Scene, page: StatePage, change: PageChange): string[] {
  const { was, tags = [], set = {}, example, isPrivate } = change;
  const added = blocksOn(after, page.title).filter(({ uuid }) => !before.blocks.has(uuid));
  return [
    ...(before.pages.has(page.uuid) ? [] : [addedPart(page.uuid)]),
    ...(was === undefined ? [] : [titlePart(page.uuid)]),
    ...(tags.length > 0 || isPrivate ? [tagsPart(page.uuid)] : []),
    ...(isPrivate ? [partOf(page.uuid, ACCESS_PROPERTY)] : []),
    ...Object.keys(set).map((name) => partOf(page.uuid, name)),
    // New blocks on a page whose content the task does not ask for are not accounted for.
    ...(example ? added.map(({ uuid }) => addedPart(uuid)) : []),
  ];
}

export function checkPage(scene: Scene, change: PageChange): Verdict {
  const { page: title, was, gone } = change;
  if (gone) return checkGone(scene, title);

  const old = was === undefined ? undefined : pageByTitle(scene.before, was);
  const page = old ? scene.after.pages.get(old.uuid) : pageByTitle(scene.after, title);
  const subject = `page "${title}"`;
  if (!page) return { checks: about(subject, [check('is there', false, 'no such page')]), explained: [] };

  const nameCheck = check('is there', page.title === title, `it is called "${page.title}"`);
  return {
    checks: about(subject, [nameCheck, ...contentChecks(scene, page, change)]),
    explained: wantedParts(scene, page, change),
  };
}
