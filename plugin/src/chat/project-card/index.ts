import { PAUSED_FEATURES } from '../../../../core/src/contracts/paused-features.ts';
import type { ProjectSummary } from '../../../../core/src/contracts/projects.ts';
import type { ProjectOverview } from '../../../../core/src/projects/project-overview.ts';
import { createButton } from '../../shared/dom/buttons.ts';
import { Component } from '../../shared/dom/component.ts';
import { createElement, DOM_ATTRIBUTE, setAttributes, setChildren, updateElement } from '../../shared/dom/element.ts';
import { icon } from '../../shared/icon-library/index.ts';
import { log } from '../../shared/logger.ts';
import { PROJECT_CARD_CLASS, PROJECT_CARD_TEXT } from './project-card-constants.ts';
import { decisionRow, newerRow, noteRow, warningRow } from './project-rows.ts';
import type { RowActions } from './project-rows.ts';
import type { ProjectReviewPort } from './types.ts';

export type ProjectCardOptions = {
  doc: Document;
  port: ProjectReviewPort | undefined;
  openBlock: (uuid: string) => void;
  ask: (text: string) => void;
};

function hasContent({ decisions, question, unmarkedPages }: ProjectOverview): boolean {
  return decisions.length > 0 || question !== null || unmarkedPages.length > 0;
}

/**
 * Where a project stands, when you come back to it: the last decision and why, what is open, and one newer note
 * that may change that decision. A missing part is left out. It goes away with the first message.
 */
export class ProjectCard extends Component {
  readonly #options: ProjectCardOptions;
  /** The project it was shown for. Each one is shown once in a chat. */
  #shown: string | null = null;

  constructor(options: ProjectCardOptions) {
    super(createElement(options.doc, 'section', { className: PROJECT_CARD_CLASS.card }));
    this.#options = options;
    updateElement(this.root, { hidden: true });
  }

  show(project: ProjectSummary | null): void {
    if (!project) return this.hide();
    if (project.uuid === this.#shown) return;

    this.#shown = project.uuid;
    updateElement(this.root, { hidden: true });
    void this.#read(project).catch((error: unknown) => log.warn('could not read a project for its card', error));
  }

  hide(): void {
    updateElement(this.root, { hidden: true });
  }

  async #read(project: ProjectSummary): Promise<void> {
    const { port } = this.#options;
    if (!port) return;

    const overview = await port.overview(project.uuid);
    const [decision] = overview.decisions;
    if (!this.#isCurrent(project) || !hasContent(overview)) return;

    const rows = [...this.#rows(overview), ...this.#privacyRow(project, overview)];
    this.#paint(project, rows);
    if (!decision || PAUSED_FEATURES.projectNewerNotes) return;

    // The search can take a while the first time, so the card doesn't wait for it.
    const note = (await port.newerNotes(project.uuid, decision))?.[0];

    if (note && this.#isCurrent(project) && !this.root.hidden) {
      this.#paint(project, [...rows, newerRow(this.#actions, note, decision)]);
    }
  }

  #isCurrent({ uuid }: ProjectSummary): boolean {
    return !this.signal.aborted && this.#shown === uuid;
  }

  get #actions(): RowActions {
    const { doc, openBlock, ask } = this.#options;
    return { doc, openBlock, ask, signal: this.signal };
  }

  #rows({ decisions: [decision], question }: ProjectOverview): HTMLElement[] {
    const actions = this.#actions;
    return [
      ...(decision ? [decisionRow(actions, decision)] : []),
      ...(decision?.why
        ? [noteRow(actions, { label: PROJECT_CARD_TEXT.why, text: decision.why, uuid: decision.uuid })]
        : []),
      ...(question ? [noteRow(actions, { label: PROJECT_CARD_TEXT.question, ...question })] : []),
    ];
  }

  /** A mark on a heading doesn't reach a page that is only linked under it, and the user may expect that. */
  #privacyRow({ uuid }: ProjectSummary, { unmarkedPages }: ProjectOverview): HTMLElement[] {
    const mark = this.#options.port?.markPrivate;
    if (!mark || unmarkedPages.length === 0) return [];

    const row = warningRow(this.#actions, unmarkedPages, async () => mark(uuid));
    return [row];
  }

  #paint({ name }: ProjectSummary, rows: readonly HTMLElement[]): void {
    const { doc } = this.#options;
    const close = createButton(doc, {
      className: PROJECT_CARD_CLASS.close,
      title: PROJECT_CARD_TEXT.close,
      icon: icon(doc, 'close'),
      signal: this.signal,
      onClick: () => this.hide(),
    });
    const title = createElement(doc, 'strong', { text: name });
    setAttributes(this.root, { [DOM_ATTRIBUTE.ariaLabel]: PROJECT_CARD_TEXT.label(name) });
    setChildren(this.root, [
      createElement(doc, 'div', { className: PROJECT_CARD_CLASS.head, children: [title, close] }),
      ...rows,
    ]);
    updateElement(this.root, { hidden: false });
  }
}
