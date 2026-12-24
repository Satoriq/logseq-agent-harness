import { ancestorsOf, childrenOf, subtreeOf } from '../practice/graph-state.ts';
import type { StateBlock } from '../practice/graph-state.ts';
import { valueChecks } from './block-checks.ts';
import { blockMarkCheck } from './privacy-marks.ts';
import {
  about,
  check,
  factChecks,
  factName,
  hasFact,
  isKey,
  keyOf,
  linkChecks,
  readBlock,
  readBlocks,
  shorten,
  standsAt,
} from './scene.ts';
import { addedPart } from './state-changes.ts';
import type { Addition, Check, Scene, Verdict } from './work-types.ts';

/** Finds the new block that a task asked for, wherever exactly the model put it, and checks what it says. */

type Fit = { block: StateBlock; checks: Check[]; size: number; isAbout: boolean };

const metCount = (checks: readonly Check[]): number => checks.filter(({ isMet }) => isMet).length;

function fitOf(scene: Scene, block: StateBlock, addition: Addition): Fit {
  const { before, after } = scene;
  const { says = [] } = addition;
  const blocks = subtreeOf(after, block);
  const words = readBlocks(after, blocks);
  const older = childrenOf(after, block).filter(({ uuid }) => before.blocks.has(uuid));
  const isFirst = older.every(({ position }) => position > block.position);
  const checks = [
    ...factChecks(words, says, addition.atLeast),
    ...valueChecks(block.properties, addition),
    ...linkChecks(scene, blocks, addition.links ?? []),
    ...(addition.isPrivate ? [blockMarkCheck(scene, block)] : []),
    ...(addition.first ? [check('is above the older ones', isFirst, 'it is not')] : []),
  ];
  return {
    block,
    checks,
    size: blocks.length,
    isAbout: says.length === 0 || says.some((fact) => hasFact(words, fact)),
  };
}

/** Of the new blocks that are about this, the one that fits best. Of two that fit as well, the one with less under it. */
function bestFit(scene: Scene, addition: Addition, taken: ReadonlySet<string>): Fit | undefined {
  const { before, after } = scene;
  const places = [addition.add].flat();
  const fits = [...after.blocks.values()]
    .filter(({ uuid }) => !before.blocks.has(uuid) && !taken.has(uuid))
    .filter((block) => places.some((place) => standsAt(scene, block, place)))
    .map((block) => fitOf(scene, block, addition))
    .filter(({ isAbout }) => isAbout);
  return fits.sort((first, second) => metCount(second.checks) - metCount(first.checks) || first.size - second.size)[0];
}

function placeName(scene: Scene, place: string): string {
  return isKey(place) ? `"${shorten(scene.blockOf(keyOf(place)).text)}"` : `page "${place}"`;
}

/** `taken` holds the new blocks that earlier additions of the same task have used up. */
export function checkAddition(scene: Scene, addition: Addition, taken: Set<string>): Verdict {
  const { before, after } = scene;
  const where = [addition.add]
    .flat()
    .map((place) => placeName(scene, place))
    .join(' or ');
  const fit = bestFit(scene, addition, taken);

  if (!fit) {
    const facts = [...(addition.says ?? []).map(factName), ...Object.values(addition.set ?? {})].join(', ');
    return {
      checks: [check(`a new block at ${where}: ${shorten(facts)}`, false, 'nothing new there about it')],
      explained: [],
    };
  }

  taken.add(fit.block.uuid);
  const words = shorten(readBlock(after, fit.block));
  const newParents = ancestorsOf(after, fit.block).filter(({ uuid }) => !before.blocks.has(uuid));
  return {
    checks: [
      check(`a new block at ${where}`, true, words),
      ...about(`the new block at ${where}`, fit.checks).map((entry) => ({
        ...entry,
        found: `${entry.found} (it says "${words}")`,
      })),
    ],
    explained: [...subtreeOf(after, fit.block), ...newParents].map(({ uuid }) => addedPart(uuid)),
  };
}
