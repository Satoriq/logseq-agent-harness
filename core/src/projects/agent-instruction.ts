import { AGENT_INSTRUCTION_PROPERTY, PROJECT_INSTRUCTIONS_PROPERTY } from '../contracts/projects.ts';
import type { GNode, PropEntry, PropertyInfo } from '../graph/graph-entities.ts';
import { blockLines, NOTHING_HIDDEN, outlineText } from '../tools/block-text.ts';
import type { HiddenReferences } from '../tools/block-text.ts';
import type { GraphBlockTree } from '../tools/graph-read-contracts.ts';
import { buildTree } from '../tools/graph-read-rendering.ts';
import type { OutlineItem } from '../tools/graph-read-rendering.ts';

/**
 * The user's rules for a project, or for one field of it, are the value of a property on its page or on the field's
 * heading. Text can't become one: what is pasted, imported or written by a model stays text, also when it reads
 * "Agent instruction:: …". So a web page or a meeting that was brought into the project can't give the AI rules.
 */

const INSTRUCTION_NAMES: ReadonlySet<string> = new Set(
  [AGENT_INSTRUCTION_PROPERTY, PROJECT_INSTRUCTIONS_PROPERTY].map((name) => name.toLowerCase()),
);

export function isAgentInstruction({ title }: Pick<PropertyInfo, 'title'>): boolean {
  return INSTRUCTION_NAMES.has(title.trim().toLowerCase());
}

function instructionsOn({ properties }: GNode): PropEntry[] {
  return properties.filter(({ info }) => isAgentInstruction(info));
}

function instructionIds(node: GNode): number[] {
  return instructionsOn(node).map(({ info }) => info.id);
}

function isForWholeProject({ title }: Pick<PropertyInfo, 'title'>): boolean {
  return title.trim().toLowerCase() === PROJECT_INSTRUCTIONS_PROPERTY.toLowerCase();
}

/** For the notes that are data: the page or block without its rules, which go to the model apart from them. */
export function withoutInstructions(node: GNode): GNode {
  return { ...node, properties: node.properties.filter(({ info }) => !isAgentInstruction(info)) };
}

export function hasAgentInstruction(block: GNode): boolean {
  return instructionIds(block).length > 0;
}

/** False too when a privacy rule hides the property itself from this reader. */
export function showsAgentInstruction(block: GNode, hidden: HiddenReferences): boolean {
  return instructionIds(block).some((id) => !hidden.has(id));
}

/** True when one of these, which stand under each other up to the page, is the text of a rule. */
export function isInsideAgentInstruction(nodes: readonly GNode[]): boolean {
  const ids = new Set(nodes.flatMap(instructionIds));
  return nodes.some(({ createdFromProperty }) => createdFromProperty !== null && ids.has(createdFromProperty));
}

/**
 * The tree with the rule of this page or field in place of what stands under it. Logseq keeps a value as a block of
 * its own, and leaves the block of an earlier value where it was, so only the one that the property names counts.
 */
export function instructionTree(tree: GraphBlockTree, owner: GNode, blocks: readonly GNode[]): GraphBlockTree {
  const current = new Set(instructionsOn(owner).flatMap(({ values }) => values.map(({ blockId }) => blockId)));
  return {
    ...tree,
    children: new Map(tree.children).set(
      owner.id,
      blocks.filter(({ id }) => current.has(id)),
    ),
  };
}

/** The user's text as they typed it. What they put under it in Logseq follows as a list. */
export function projectRuleText(items: readonly OutlineItem[], hidden: HiddenReferences): string {
  return items
    .map(({ node, depth }) =>
      depth === 0 ? blockLines(node, hidden).join('\n') : outlineText({ node, depth: depth - 1 }, hidden),
    )
    .join('\n');
}

function linesUnder(tree: GraphBlockTree, id: number, depth = 0): OutlineItem[] {
  const children = tree.children.get(id) ?? [];
  return children.flatMap((node) => [{ node, depth }, ...linesUnder(tree, node.id, depth + 1)]);
}

/** What the user wrote for the whole project, and every block that Logseq keeps for it. For their own editor only. */
export function wholeProjectRule(page: GNode, blocks: readonly GNode[]): { text: string; blocks: GNode[] } {
  const properties = page.properties.filter(({ info }) => isForWholeProject(info));
  const ids = new Set(properties.map(({ info }) => info.id));
  const tree = instructionTree(buildTree(page, [...blocks]), { ...page, properties }, blocks);
  return {
    text: projectRuleText(linesUnder(tree, page.id), NOTHING_HIDDEN),
    blocks: blocks.filter(
      ({ parentId, createdFromProperty }) =>
        parentId === page.id && createdFromProperty !== null && ids.has(createdFromProperty),
    ),
  };
}
