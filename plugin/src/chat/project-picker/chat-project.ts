import type { ProjectChoice, ProjectSummary } from '../../../../core/src/contracts/projects.ts';
import type { Tab } from '../../workspace/tab-layout/index.ts';

/** Undefined until the list was read, null when the graph has none. */
export type KnownProjects = readonly ProjectSummary[] | null | undefined;

/**
 * Which project a chat belongs to. Its engine keeps the answer with the chat. The tab keeps only what was
 * chosen since and not sent yet, so a change made in another window is followed here.
 */
export class ChatProject {
  readonly #tab: Pick<Tab, 'project'>;
  #recorded: string | undefined;
  known: KnownProjects;

  constructor(tab: Pick<Tab, 'project'>) {
    this.#tab = tab;
  }

  get uuid(): string | null {
    const { project } = this.#tab;
    return project === undefined ? (this.#recorded ?? null) : project;
  }

  get summary(): ProjectSummary | undefined {
    return this.known?.find(({ uuid }) => uuid === this.uuid);
  }

  /** The open graph doesn't list it: this is another graph, or the user took it off the list. */
  get isElsewhere(): boolean {
    return this.uuid !== null && this.known !== undefined && this.summary === undefined;
  }

  /** What the next message says. Undefined says nothing, and the chat keeps its project. */
  get choice(): ProjectChoice | undefined {
    if (this.isElsewhere) return undefined;

    return this.#tab.project === undefined ? this.#recorded : this.#tab.project;
  }

  /** What the engine has on record for the chat that is shown now. */
  showRecorded(uuid: string | undefined): void {
    this.#recorded = uuid;
    if (this.#tab.project === (uuid ?? null)) delete this.#tab.project;
  }

  /** What was said about one project must not be answered with another one's rules. */
  needsOwnChat(uuid: string): boolean {
    return this.#recorded !== undefined && this.#recorded !== uuid;
  }

  choose(uuid: string | null): void {
    if (uuid === (this.#recorded ?? null)) delete this.#tab.project;
    else this.#tab.project = uuid;
  }

  /** The engine took a message with this choice. */
  markSent(choice: ProjectChoice | undefined): void {
    if (choice !== undefined) this.showRecorded(choice ?? undefined);
  }
}
