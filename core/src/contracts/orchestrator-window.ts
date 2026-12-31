/**
 * The Orchestrator works for one Logseq window at a time and only with the graph that this window shows.
 *
 * Each window sends its own id with every request. It goes into the address, because a header of our own would need
 * a permission that an older Orchestrator does not give, and the panel could not even ask that Orchestrator to restart.
 */
export const WINDOW_PARAMETER = 'window';
export const WINDOW_PATH = '/v1/window';

export type WindowRequest = {
  /** The graph this window shows. Left out while none is open. */
  graph?: string;
  /** The graph's own folder, which tells two graphs of one name apart. */
  path?: string;
  /** The user opened the panel or the app here, or asked for the Orchestrator in this window, so it leaves the one that has it. */
  take?: boolean;
  /** The user chose another open window, by its id from `windows`. */
  moveTo?: string;
};

/** A Logseq window that the Orchestrator can work with. */
export type OrchestratorWindowInfo = { id: string; graph: string; isConnected: boolean };

export type WindowReply = {
  /** The Orchestrator answers this window. */
  isConnected: boolean;
  /** The graph of the window that has the Orchestrator. */
  graph: string | null;
  /** The Orchestrator reads no note until this window has opened its graph there and sent the privacy lists for it. */
  needsLists?: boolean;
  /** The windows that are open now, and the connected one even when it is closed. An older Orchestrator leaves them out. */
  windows?: OrchestratorWindowInfo[];
};

/** What a window without the Orchestrator says wherever it would have used it. */
export function otherWindowMessage(graph: string | null | undefined): string {
  const other = graph ? `the Logseq window that shows "${graph}"` : 'another Logseq window';
  return `The Orchestrator works with ${other}. To use it here, close the Logseq AI panel in this window and open it again, or choose "Use in this window" in the plugin settings under Orchestrator service.`;
}
