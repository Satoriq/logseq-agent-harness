import { readFile } from 'node:fs/promises';
import type { ServerResponse } from 'node:http';
import { isAbsolute } from 'node:path';
import { isRecord } from '../../../../core/src/shared/guards.ts';
import type { OrchestratorWindowInfo } from '../../../../core/src/contracts/orchestrator-window.ts';
import { toMilliseconds } from '../../../../core/src/shared/units.ts';
import type { GraphPlace } from '../../tools/graph-read-tools.ts';
import { writeFileAtomic } from '../orchestrator-configuration/index.ts';

/** A stream that reconnects leaves a short gap. A window without a request for longer is closed. */
const CLOSED_AFTER_MS = 3_000;
/** An open window reports every half minute, and one in the background as rarely as once a minute. */
const REPORT_VALID_MS = toMilliseconds({ minutes: 2 });

type SavedWindow = GraphPlace & {
  id: string;
  /** The window has sent the privacy lists of this graph since it opened it here. */
  hasLists: boolean;
};

type AnyPlace = { graph: string | null; root: string | null };

function isSamePlace(first: AnyPlace, second: AnyPlace): boolean {
  return first.graph === second.graph && first.root === second.root;
}

function parseWindow(value: unknown): SavedWindow | null {
  if (!isRecord(value)) return null;

  const { id, graph, root, hasLists } = value;
  const isValidRoot = root === null || (typeof root === 'string' && isAbsolute(root));
  return typeof id === 'string' && typeof graph === 'string' && graph !== '' && isValidRoot
    ? { id, graph, root, hasLists: hasLists === true }
    : null;
}

/**
 * The one Logseq window that this Orchestrator works for, with the graph it shows. It is saved, so a restarted Orchestrator comes
 * back to the same graph. Another window gets the Orchestrator only when the user asks for it there.
 */
export class ConnectedWindow {
  readonly #file: string;
  readonly #now: () => number;
  readonly #requests = new Set<ServerResponse>();
  /** What each open window showed when it last reported. */
  readonly #reports = new Map<string, GraphPlace & { at: number }>();
  #window: SavedWindow | null;
  #lastRequestAt: number;

  private constructor(file: string, window: SavedWindow | null, now: () => number) {
    this.#file = file;
    this.#window = window;
    this.#now = now;
    // After a restart the window needs a moment to come back.
    this.#lastRequestAt = now();
  }

  static async open(file: string, now: () => number = Date.now): Promise<ConnectedWindow> {
    const text = await readFile(file, 'utf8').catch(() => 'null');

    try {
      return new ConnectedWindow(file, parseWindow(JSON.parse(text)), now);
    } catch {
      return new ConnectedWindow(file, null, now);
    }
  }

  /** The graph of the connected window; null until the first one connects. */
  get place(): GraphPlace | null {
    return this.#window;
  }

  /** Whether the Orchestrator answers this window. Before the first one connects it answers all. */
  answers(id: string | undefined): boolean {
    return this.#window === null || this.#window.id === id;
  }

  /**
   * Whether a window may connect without being asked for: nobody has the Orchestrator, or Logseq was started again. The
   * window then has a new id, but it shows the very graph that the closed one showed.
   */
  #canConnect(place: GraphPlace): boolean {
    if (!this.#window) return true;

    const isClosed = this.#requests.size === 0 && this.#now() - this.#lastRequestAt > CLOSED_AFTER_MS;
    return isClosed && isSamePlace(this.#window, place);
  }

  /** A window says which graph it shows; null while it shows none. */
  report(id: string, place: GraphPlace | null): void {
    if (place) this.#reports.set(id, { ...place, at: this.#now() });
    else this.#reports.delete(id);

    for (const [other, { at }] of this.#reports) if (this.#now() - at > REPORT_VALID_MS) this.#reports.delete(other);
  }

  /** The windows that the user can choose from, in a steady order. */
  windows(): OrchestratorWindowInfo[] {
    const connected = this.#window;
    const graphs = new Map([...this.#reports].map(([id, { graph }]) => [id, graph]));
    if (connected) graphs.set(connected.id, connected.graph);

    return [...graphs]
      .map(([id, graph]) => ({ id, graph, isConnected: id === connected?.id }))
      .sort((first, second) => first.graph.localeCompare(second.graph) || first.id.localeCompare(second.id));
  }

  /** The user chose an open window from the list. False when it is closed by now. */
  async moveTo(id: string): Promise<boolean> {
    const report = this.#reports.get(id);
    if (!report || this.#now() - report.at > REPORT_VALID_MS) return false;

    await this.connect(id, report);
    return true;
  }

  /** Connects a window that may have the Orchestrator, or that the user chose. False when nothing changed. */
  async offer(id: string, place: GraphPlace, isChosen: boolean): Promise<boolean> {
    if (this.#window?.id === id || !(isChosen || this.#canConnect(place))) return false;

    await this.connect(id, place);
    return true;
  }

  /** Remembers the window and its graph. The one before gets no further events. */
  async connect(id: string, { graph, root }: GraphPlace): Promise<void> {
    const before = this.#window;
    const isSameGraph = before !== null && isSamePlace(before, { graph, root });
    if (before?.id === id && isSameGraph) return;

    // Lists are stored by name, so even the same name in another folder waits for its own.
    this.#window = { id, graph, root, hasLists: isSameGraph && before.hasLists };

    if (before?.id !== id) {
      this.#lastRequestAt = this.#now();
      this.#endStreams();
    }

    await this.#save();
  }

  /**
   * Whether notes of this graph may be read: it is the window's graph, and its privacy lists are here. Without them
   * the Orchestrator would fall back to an older, looser list. An Orchestrator that no window uses has only its own configuration.
   */
  mayRead(place: AnyPlace): boolean {
    return this.#window === null || (this.#window.hasLists && isSamePlace(this.#window, place));
  }

  /** Whether the window still has to open its graph here or send the lists for it. */
  needsLists(place: GraphPlace | null): boolean {
    return this.#window !== null && !this.mayRead(place ?? this.#window);
  }

  /** The window sent the lists of a graph. They count only for the graph that it shows now. */
  async listsArrived(id: string | undefined, graph: string): Promise<void> {
    if (this.#window?.id !== id || this.#window?.graph !== graph || this.#window.hasLists) return;

    this.#window = { ...this.#window, hasLists: true };
    await this.#save();
  }

  #save(): Promise<void> {
    return writeFileAtomic(this.#file, `${JSON.stringify(this.#window)}\n`);
  }

  /** Notes a request that the Orchestrator answers, which shows that its window is still open. */
  track(id: string | undefined, response: ServerResponse): void {
    if (!this.answers(id)) return;

    this.#requests.add(response);
    response.once('close', () => {
      if (this.#requests.delete(response)) this.#lastRequestAt = this.#now();
    });
  }

  #endStreams(): void {
    const requests = [...this.#requests];
    this.#requests.clear();
    // Only a stream has sent its headers and is still open. Any other request ends by itself.
    for (const response of requests) if (response.headersSent) response.destroy();
  }
}
