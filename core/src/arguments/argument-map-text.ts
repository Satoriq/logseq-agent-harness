import type { GNode, Ref } from '../graph/graph-entities.ts';
import { truncate } from '../shared/text-format.ts';
import { WHITESPACE_RUN } from '../shared/text-patterns.ts';
import { nodeIdTag, titleOf } from '../tools/graph-read-rendering.ts';
import type { ArgumentEdge, ArgumentMap } from './argument-map.ts';

const MAX_LABEL_CHARS = 70;
const MAX_LINE_CHARS = 400;
/** Everything that Mermaid could read as its own syntax inside a quoted label. */
const DIAGRAM_SYNTAX = /["`<>#;\\]/gu;
const LABEL_BREAK = /[[\]{}|]/gu;

type Shown = { map: ArgumentMap; hidden: Map<number, Ref> };

function oneLine(node: GNode, { hidden }: Shown, maxChars: number): string {
  return truncate(titleOf(node, hidden).replace(WHITESPACE_RUN, ' ').trim(), maxChars);
}

/** What the evidence of a claim adds up to, without weighing it. */
function balance(edges: readonly ArgumentEdge[]): string {
  const opposing = edges.filter(({ relation }) => relation === 'opposes').length;
  if (opposing === 0) return 'only supported';

  return opposing === edges.length ? 'only opposed' : 'contested';
}

function claimLines(claim: GNode, edges: readonly ArgumentEdge[], shown: Shown): string[] {
  return [
    `- ${oneLine(claim, shown, MAX_LINE_CHARS)}${nodeIdTag(claim)} (${balance(edges)})`,
    ...edges.flatMap(({ evidence, relation }) => {
      const note = shown.map.notes.get(evidence);
      return note ? [`  - ${relation}: ${oneLine(note, shown, MAX_LINE_CHARS)}${nodeIdTag(note)}`] : [];
    }),
  ];
}

function diagramLabel(node: GNode, shown: Shown): string {
  return oneLine(node, shown, MAX_LABEL_CHARS).replace(DIAGRAM_SYNTAX, ' ').replace(LABEL_BREAK, ' ').trim() || '…';
}

function diagram(shown: Shown): string[] {
  const { notes, edges } = shown.map;
  const used = new Set(edges.flatMap(({ claim, evidence }) => [claim, evidence]));
  return [
    '```mermaid',
    'flowchart BT',
    ...[...notes.values()]
      .filter(({ id }) => used.has(id))
      .map((node) => `  n${node.id}["${diagramLabel(node, shown)}"]`),
    ...edges.map(({ claim, evidence, relation }) =>
      relation === 'supports' ? `  n${evidence} -->|supports| n${claim}` : `  n${evidence} -.->|opposes| n${claim}`,
    ),
    '```',
  ];
}

/** Claims with what speaks for and against them, then the same as a diagram that the panel draws. */
export function argumentMapText(map: ArgumentMap, hidden: Map<number, Ref>): string {
  const shown = { map, hidden };
  const claims = [...map.notes.values()].flatMap((note) => {
    const edges = map.edges.filter(({ claim }) => claim === note.id);
    return edges.length === 0 ? [] : [claimLines(note, edges, shown)];
  });
  return [
    'Claims and the notes that speak for or against them:',
    ...claims.flat(),
    ...(map.isCut ? ['(The map goes on. Ask again from one of the claims at its edge.)'] : []),
    '',
    'As a diagram:',
    ...diagram(shown),
  ].join('\n');
}
