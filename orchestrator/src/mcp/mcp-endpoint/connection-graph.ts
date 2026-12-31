import { GraphError } from '../../../../core/src/graph/graph-query.ts';
import type { Refusal, RefusalReason } from '../../../../core/src/contracts/connected-apps.ts';
import { safeException } from '../../observability/orchestrator-logger/graph-exception.ts';
import { log } from '../../observability/orchestrator-logger/index.ts';
import type { GraphPlace, OnlyGraph } from '../../tools/graph-read-tools.ts';

/** Which graph a connected app's connection is for, and what the app is told about it. */

/** The part of a saved connection that a request needs. `place` is null for one from before each graph had its own. */
export type ConnectionGraph = { server: string; place: GraphPlace | null };

export type RefusalOptions = {
  /** The graphs that this app has connections to, so it already knows their names. */
  appPlaces?: readonly GraphPlace[];
  /** Told why a request got no notes. */
  onRefused?: (refusal: Refusal) => void;
};

export const OLD_CONNECTION =
  'This connection was made before each graph had its own, so it gives no notes any more. Ask the user to open the ' +
  'plugin settings of Logseq AI, press Connect under "Connected apps", and then quit this app and open it again.';

/** The causes that have nothing to do with which graph is open. An unknown one is in the Orchestrator's log. */
const FAILURE_TEXT = {
  'no-graph': 'No graph is open for Logseq AI. Ask the user to open Logseq and the Logseq AI panel in it.',
  'graph-unavailable':
    'Logseq does not find the graph of this connection. Ask the user whether Logseq is running and the graph still exists.',
  'lists-pending':
    'Logseq has not sent the privacy lists of this graph yet, so no note may be read. Try again in a minute. If it ' +
    'stays like this, ask the user whether the Logseq window with this graph is still open.',
  busy: 'Logseq took too long to answer. The computer may be overloaded. Try again in a minute.',
  failed:
    'Logseq AI could not check which graph is open. Try again in a minute. The log of its Orchestrator has the error.',
} as const satisfies Partial<Record<RefusalReason, string>>;
type FailureReason = keyof typeof FAILURE_TEXT;

/** Quoted as JSON, so a graph's name can't end the sentence it stands in. */
const quoted = ({ graph }: GraphPlace): string => JSON.stringify(graph);

function hasPlace(places: readonly GraphPlace[], { graph, root }: GraphPlace): boolean {
  return places.some((place) => place.graph === graph && place.root === root);
}

/** Keeps the request in the graph of its connection, and tells the app and the settings page when it is another one. */
export function onlyGraphOf(place: GraphPlace, { appPlaces = [], onRefused }: RefusalOptions): OnlyGraph {
  const name = quoted(place);
  const howToOpen =
    `Nothing was read or changed. Ask the user to open ${name} in that window, or to open the Logseq AI panel in ` +
    `the Logseq window that shows ${name}. Then try again.`;

  const refuse = (open: GraphPlace): string => {
    const reason = open.graph === place.graph ? 'other-folder' : 'other-graph';
    onRefused?.({ reason, openGraph: open.graph });

    if (reason === 'other-folder') {
      return (
        `Refused: this connection is for the graph ${name} of another Logseq on this computer. The Logseq window that ` +
        `Logseq AI works with shows a different graph with the same name. ${howToOpen}`
      );
    }

    // An app that has no connection to the open graph does not learn its name.
    const shown = hasPlace(appPlaces, open) ? `the graph ${quoted(open)}` : 'another graph';
    return (
      `Refused: this connection is only for the graph ${name}, but the Logseq window that Logseq AI works with shows ` +
      `${shown} now. ${howToOpen}`
    );
  };

  return { ...place, refuse };
}

function failureReason(error: unknown): FailureReason {
  const isKnown = error instanceof GraphError && Object.hasOwn(FAILURE_TEXT, error.code);
  return isKnown ? (error.code as FailureReason) : 'failed';
}

/** Why the graph could not be used, in words for the app. */
export function graphFailure(error: unknown, { onRefused }: RefusalOptions): string {
  // `onlyGraphOf` has already told about this one.
  if (error instanceof GraphError && error.code === 'other-graph') return error.message;

  const reason = failureReason(error);
  if (reason === 'failed') log.warn('the graph of a connected app was not checked', safeException(error));

  onRefused?.({ reason });
  return `Refused: ${FAILURE_TEXT[reason]}`;
}

export function graphInstructions({ server, place }: ConnectionGraph): string {
  if (!place) return OLD_CONNECTION;

  return (
    `This connection, "${server}", is only for the graph ${quoted(place)}. Another graph has a connection of its own ` +
    'with the same tools. Use the one for the graph that the user names, and ask when it is not clear which they mean.'
  );
}

/** Some apps show a model only the tools, not our instructions, so each tool names its graph. */
export function describedForGraph<Tool extends { description: string }>(
  tool: Tool,
  connection: ConnectionGraph | undefined,
): Tool {
  if (!connection?.place) return tool;

  return { ...tool, description: `Logseq graph ${quoted(connection.place)}. ${tool.description}` };
}

/** How an app that shows titles names this server. */
export function serverTitle(connection: ConnectionGraph | undefined): { title?: string } {
  return connection?.place ? { title: `Logseq: ${connection.place.graph}` } : {};
}
