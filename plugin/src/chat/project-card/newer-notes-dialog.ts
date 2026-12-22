import type { ProjectSummary } from '../../../../core/src/contracts/projects.ts';
import type { DecisionSummary } from '../../../../core/src/projects/project-overview.ts';
import { errorMessage } from '../../../../core/src/shared/errors.ts';
import { createElement, setChildren } from '../../shared/dom/element.ts';
import { createStatusLine } from '../../shared/dom/status-line.ts';
import { ModalDialog } from '../../shared/modal-dialog/index.ts';
import {
  MAX_DECISIONS_CHECKED,
  MAX_NEWER_SHOWN,
  PROJECT_CARD_CLASS,
  PROJECT_REVIEW_KEY,
  PROJECT_REVIEW_TEXT,
} from './project-card-constants.ts';
import type { ProjectCardOptions } from './index.ts';
import { decisionRow, newerRow } from './project-rows.ts';
import type { RowActions } from './project-rows.ts';
import type { ProjectReviewPort } from './types.ts';

type NewerNotesOptions = Omit<ProjectCardOptions, 'port'> & {
  port: ProjectReviewPort;
  host: HTMLElement;
  project: ProjectSummary;
};

/** Every decision in force that has newer notes about the same thing. For ideas and choices worth another look. */
class NewerNotesDialog {
  readonly #options: NewerNotesOptions;
  readonly #modal: ModalDialog;
  readonly #found: HTMLElement[] = [];

  constructor(options: NewerNotesOptions) {
    const title = PROJECT_REVIEW_TEXT.title(options.project.name);
    this.#options = options;
    this.#modal = new ModalDialog({
      ...{ document: options.doc, host: options.host, label: title, title },
      closeTitle: PROJECT_REVIEW_TEXT.close,
      instanceKey: PROJECT_REVIEW_KEY,
    });
  }

  async open(): Promise<void> {
    this.#paint(PROJECT_REVIEW_TEXT.searching);
    this.#modal.open();

    try {
      const message = await this.#search();
      if (!this.#modal.isClosed) this.#paint(message);
    } catch (error) {
      if (!this.#modal.isClosed) this.#paint(errorMessage(error, PROJECT_REVIEW_TEXT.failed));
    }
  }

  /** What to say at the end, or null when the list speaks for itself. */
  async #search(): Promise<string | null> {
    const { port, project } = this.#options;
    const { decisions } = await port.overview(project.uuid);
    if (decisions.length === 0) return PROJECT_REVIEW_TEXT.noDecisions;

    for (const decision of decisions.slice(0, MAX_DECISIONS_CHECKED)) {
      const notes = await port.newerNotes(project.uuid, decision);
      if (this.#modal.isClosed) return null;
      if (notes === null) return PROJECT_REVIEW_TEXT.noIndex;
      if (notes.length === 0) continue;

      this.#found.push(this.#group(decision, notes.slice(0, MAX_NEWER_SHOWN)));
      this.#paint(PROJECT_REVIEW_TEXT.searching);
    }

    return this.#found.length > 0 ? null : PROJECT_REVIEW_TEXT.none;
  }

  #group(decision: DecisionSummary, notes: Parameters<typeof newerRow>[1][]): HTMLElement {
    const { doc, openBlock, ask } = this.#options;

    const leave = (action: (value: string) => void) => (value: string) => {
      this.#modal.close();
      action(value);
    };

    const actions: RowActions = {
      ...{ doc, openBlock: leave(openBlock), ask: leave(ask) },
      signal: this.#modal.lifecycleSignal,
    };
    return createElement(doc, 'div', {
      className: PROJECT_CARD_CLASS.decision,
      children: [decisionRow(actions, decision), ...notes.map((note) => newerRow(actions, note, decision))],
    });
  }

  #paint(status: string | null): void {
    const { doc } = this.#options;
    setChildren(this.#modal.body, [
      createElement(doc, 'div', { className: PROJECT_CARD_CLASS.hint, text: PROJECT_REVIEW_TEXT.about }),
      ...this.#found,
      status !== null && createStatusLine(doc, status),
    ]);
  }
}

export function openNewerNotesDialog(options: NewerNotesOptions): void {
  void new NewerNotesDialog(options).open();
}
