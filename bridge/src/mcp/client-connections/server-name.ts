import type { GraphPlace } from '../../tools/graph-read-tools.ts';
import { isSameGraph } from './connection-store.ts';
import type { ClientConnection } from './connection-store.ts';

const PREFIX = 'logseq-';
/** For a name without a letter that the apps allow, such as one in Cyrillic. */
const NAMELESS_GRAPH = 'graph';

/** A model sees "mcp__<server>__<tool>", which may have 64 characters. */
const MAX_GRAPH_PART_CHARS = 24;
const ACCENTS = /\p{M}/gu;
/** Codex allows no other characters in the name of a server. */
const NOT_ALLOWED = /[^A-Za-z0-9_-]+/gu;
const EDGE_DASHES = /^-+|-+$/gu;
/** "logseq-ai" is OLD_SERVER_NAME, and with 8 digits after it, it belongs to a project of Codex. */
const TAKEN_BY_OURSELVES = /^ai(?:-[\da-f]{8})?$/iu;

function graphPart(graph: string): string {
  const plain = graph.normalize('NFKD').replace(ACCENTS, '').replace(NOT_ALLOWED, '-').replace(EDGE_DASHES, '');
  const part = plain.slice(0, MAX_GRAPH_PART_CHARS).replace(EDGE_DASHES, '') || NAMELESS_GRAPH;
  return TAKEN_BY_OURSELVES.test(part) ? `${NAMELESS_GRAPH}-${part}` : part;
}

/** "logseq-Demo" for the graph "Demo", the same in every app. A second graph that would get this name has a number. */
export function serverNameFor(place: GraphPlace, connections: readonly ClientConnection[]): string {
  const known = connections.find((connection) => isSameGraph(connection.place, place));
  if (known) return known.server;

  const taken = new Set(connections.map(({ server }) => server.toLowerCase()));
  const name = `${PREFIX}${graphPart(place.graph)}`;
  let free = name;
  for (let number = 2; taken.has(free.toLowerCase()); number += 1) free = `${name}-${number}`;
  return free;
}
