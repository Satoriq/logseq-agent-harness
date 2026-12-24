import { chainOf, isPage } from '../graph/graph-entities.ts';
import type { GNode } from '../graph/graph-entities.ts';
import type { ReadToolDeps } from '../tools/graph-read-contracts.ts';
import type { GraphReadCollector } from '../tools/graph-read-rendering.ts';
import { relationOf } from './argument-links.ts';
import type { ArgumentRelation } from './argument-links.ts';

/** How far the map goes from where it starts: evidence for a claim can be a claim with evidence of its own. */
const MAX_STEPS = 4;
const MAX_NOTES = 80;
const MAX_LINKS_TO_NOTE = 200;

export type ArgumentEdge = { claim: number; evidence: number; relation: ArgumentRelation };
export type ArgumentMap = { notes: Map<number, GNode>; edges: ArgumentEdge[]; isCut: boolean };

type Session = { dependencies: Pick<ReadToolDeps, 'reader'>; collector: GraphReadCollector };
type Line = { claim: GNode; targetId: number; relation: ArgumentRelation };

/** The blocks that say what a note does for the claim above them. The one link of such a line is the note. */
function argumentLines(nodes: readonly GNode[], collector: GraphReadCollector): Line[] {
  return nodes.flatMap((node) => {
    const relation = relationOf(node.title);
    const [claim] = chainOf(node);
    const [target] = node.refs;
    if (!relation || !claim || !target || node.createdFromProperty !== null) return [];

    if (!collector.canOpen(node, chainOf(node)) || !collector.canOpen(claim, chainOf(claim))) {
      collector.markHidden();
      return [];
    }

    return [{ claim, targetId: target.id, relation }];
  });
}

/** Every line that touches these notes: what stands under them, and what they are evidence for. */
async function linesAround({ dependencies, collector }: Session, notes: readonly GNode[]): Promise<Line[]> {
  const { reader } = dependencies;
  const under = await reader.childBlocks(notes.map(({ id }) => id));
  const above = await Promise.all(notes.map(({ id }) => reader.backlinks(id, MAX_LINKS_TO_NOTE)));
  return argumentLines([...new Map([...under, ...above.flat()].map((node) => [node.id, node])).values()], collector);
}

/** The notes that these lines name and the map does not hold yet. */
async function newNotes({ dependencies, collector }: Session, map: ArgumentMap, lines: readonly Line[]) {
  const claims = lines.map(({ claim }) => claim);
  const evidenceIds = [...new Set(lines.map(({ targetId }) => targetId))].filter((id) => !map.notes.has(id));
  const evidence = evidenceIds.length === 0 ? [] : await dependencies.reader.byIds(evidenceIds);
  const readable = evidence.filter((node) => collector.canOpen(node, chainOf(node)));
  collector.markHidden(evidence.length - readable.length);
  const found = new Map([...claims, ...readable].map((node) => [node.id, node]));
  return [...found.values()].filter(({ id }) => !map.notes.has(id));
}

function addEdges(map: ArgumentMap, lines: readonly Line[]): void {
  const known = new Set(map.edges.map(({ claim, evidence, relation }) => `${claim} ${evidence} ${relation}`));

  for (const { claim, targetId, relation } of lines) {
    const key = `${claim.id} ${targetId} ${relation}`;
    if (known.has(key) || !map.notes.has(claim.id) || !map.notes.has(targetId)) continue;

    known.add(key);
    map.edges.push({ claim: claim.id, evidence: targetId, relation });
  }
}

/** Follows the lines from a few notes until nothing new comes up, or the map is as large as one can read. */
export async function argumentMapFrom(session: Session, start: readonly GNode[]): Promise<ArgumentMap> {
  const map: ArgumentMap = { notes: new Map(), edges: [], isCut: false };
  let current = [...start];

  for (let step = 0; step < MAX_STEPS && current.length > 0; step += 1) {
    for (const note of current) map.notes.set(note.id, note);

    const lines = await linesAround(session, current);
    const found = await newNotes(session, map, lines);
    const room = Math.max(0, MAX_NOTES - map.notes.size);
    const added = step + 1 === MAX_STEPS ? [] : found.slice(0, room);
    if (added.length < found.length) map.isCut = true;

    for (const note of added) map.notes.set(note.id, note);

    addEdges(map, lines);
    current = added;
  }

  return map;
}

/** The claims on a page: every block that has a line of evidence under it, and the page itself when it has one. */
export function claimsOn(page: GNode, blocks: readonly GNode[]): GNode[] {
  const parentIds = new Set(blocks.filter(({ title }) => relationOf(title)).map(({ parentId }) => parentId));
  return [page, ...blocks].filter((node) => parentIds.has(node.id) || (isPage(node) && parentIds.size === 0));
}
