import { animateOpening } from '../../shared/dom/animate-opening.ts';
import { createButton } from '../../shared/dom/buttons.ts';
import { classNames } from '../../shared/dom/class-names.ts';
import { createElement, DOM_ATTRIBUTE, setAttributes, setChildren, updateElement } from '../../shared/dom/element.ts';
import { icon } from '../../shared/icon-library/index.ts';
import { CHAT_ICON_SIZE_PX, RUN_TEXT, STEPS_CLASS } from './chat-view-constants.ts';
import { renderSteps } from './step-rows.ts';
import type { Step } from './step-rows.ts';

/** A step whose change card already shows it is no row here. */
function isShown({ row }: Step): boolean {
  return !row.classList.contains(STEPS_CLASS.shownAsChange);
}

/** The steps between two thoughts. They fold to one line, which opens them again. */
export class StepGroup {
  readonly root: HTMLElement;
  readonly #doc: Document;
  readonly #head: HTMLButtonElement;
  readonly #body: HTMLElement;
  readonly #steps: Step[] = [];
  #isOpen = true;
  #isOnlyGroup = true;
  /** You opened or closed it yourself: don't fold it for you. */
  #isTouched = false;

  constructor(doc: Document) {
    this.#doc = doc;
    this.#head = createButton(doc, {
      className: STEPS_CLASS.groupHead,
      title: RUN_TEXT.stepsTitle,
      content: [],
      onClick: () => {
        this.#isTouched = true;
        animateOpening(this.root, 'section', () => this.#setOpen(!this.#isOpen));
      },
    });
    this.#body = createElement(doc, 'div', { className: STEPS_CLASS.groupBody });
    this.root = createElement(doc, 'div', { className: STEPS_CLASS.group, children: [this.#head, this.#body] });
  }

  /** Its steps that have a row. */
  get shown(): readonly Step[] {
    return this.#steps.filter(isShown);
  }

  add(step: Step): void {
    this.#steps.push(step);
    this.#body.append(step.row);
    this.render();
  }

  /** Draws the rows again after one of its steps changed. */
  render(): void {
    renderSteps(this.#steps);
    const { shown } = this;
    const failedCount = shown.filter(({ state }) => state === 'failure').length;
    const verbs = [...new Set(shown.map(({ verb }) => verb))].join(', ');
    const summary = [
      !this.#isOnlyGroup && RUN_TEXT.actionCount(shown.length),
      failedCount > 0 && RUN_TEXT.failedCount(failedCount),
    ]
      .filter(Boolean)
      .join(' · ');
    setChildren(this.#head, [
      createElement(this.#doc, 'span', {
        children: [
          createElement(this.#doc, 'span', { text: summary ? `${verbs} · ` : verbs }),
          summary !== '' && createElement(this.#doc, 'span', { text: summary }),
        ],
      }),
      icon(this.#doc, 'chevron', CHAT_ICON_SIZE_PX.chevron),
    ]);
    updateElement(this.root, { hidden: shown.length === 0 });
  }

  /** `isSplit`: thoughts stand between the steps. Without them the steps are one list, with no line of its own. */
  update({ isSplit, isOpen, only }: { isSplit: boolean; isOpen: boolean; only: boolean }): void {
    if (this.#isOnlyGroup !== only) {
      this.#isOnlyGroup = only;
      this.render();
    }

    // One row says more than a line that stands for it.
    const hasHead = isSplit && this.shown.filter(({ row }) => !row.hidden).length > 1;
    updateElement(this.#head, { hidden: !hasHead });
    if (!hasHead) this.#setOpen(true);
    else if (!this.#isTouched) this.#setOpen(isOpen);
  }

  #setOpen(isOpen: boolean): void {
    this.#isOpen = isOpen;
    this.root.className = classNames(STEPS_CLASS.group, { [STEPS_CLASS.groupFolded]: !isOpen });
    setAttributes(this.#head, { [DOM_ATTRIBUTE.ariaExpanded]: String(isOpen) });
  }
}
