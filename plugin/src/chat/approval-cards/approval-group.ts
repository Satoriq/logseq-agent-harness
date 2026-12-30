import { animateOpening } from '../../shared/dom/animate-opening.ts';
import { createButton } from '../../shared/dom/buttons.ts';
import { DOM_ATTRIBUTE, setAttributes, setChildren, updateElement, createElement } from '../../shared/dom/element.ts';
import { icon } from '../../shared/icon-library/index';
import type { ApprovalOutcome } from '../../../../core/src/contracts/approval.ts';
import { APPROVAL_CLASS, APPROVAL_TEXT, CARD_ICON_SIZE, COLLAPSE_MS } from './approval-cards-constants.ts';
import { groupSummary, resolvedState, splitTitle } from './approval-card-view.ts';

/** What the group needs of each card in it. */
export type GroupedCard = {
  readonly view: { readonly tool: string };
  readonly root: HTMLElement;
  readonly outcome: ApprovalOutcome | null;
  readonly isUndoable: boolean;
};

/**
 * The cards of one answer. Two or more get a summary line, "5 changes · 4 applied · 1 not applied",
 * that opens and closes them, and "Undo all" when more than one can be taken back; the group folds 1 s after its last card finishes.
 */
export class ApprovalGroup {
  readonly root: HTMLElement;
  readonly body: HTMLElement;
  readonly #doc: Document;
  readonly #head: HTMLButtonElement;
  readonly #undoAll: HTMLButtonElement;
  #cards: GroupedCard[] = [];
  readonly #pageRows = new Map<GroupedCard, { root: HTMLElement; title: HTMLElement }>();
  #foldTimer: ReturnType<typeof setTimeout> | undefined;

  constructor(doc: Document, onUndoAll: () => Promise<void>) {
    this.#doc = doc;
    this.root = createElement(doc, 'div', { className: APPROVAL_CLASS.group });
    this.#head = createButton(doc, {
      className: APPROVAL_CLASS.groupHead,
      title: APPROVAL_TEXT.groupToggleTitle,
      content: [],
      stopsPropagation: true,
      onClick: () => this.#toggle(),
    });
    this.#undoAll = createButton(doc, {
      className: APPROVAL_CLASS.undoAll,
      ...APPROVAL_TEXT.action.undoAll,
      stopsPropagation: true,
      onClick: () => {
        this.#undoAll.disabled = true;
        void onUndoAll().finally(() => {
          this.#undoAll.disabled = false;
          this.refreshSummary();
        });
      },
    });
    updateElement(this.#head, { hidden: true });
    updateElement(this.#undoAll, { hidden: true });
    this.body = createElement(doc, 'div', { className: APPROVAL_CLASS.groupBody });
    this.root.append(
      createElement(doc, 'div', { className: APPROVAL_CLASS.groupTop, children: [this.#head, this.#undoAll] }),
      this.body,
    );
  }

  add(card: GroupedCard): void {
    this.#cards.push(card);
    this.body.append(card.root);
  }

  /** Takes a card out; the group leaves with its last one. */
  remove(card: GroupedCard): void {
    this.#cards = this.#cards.filter((other) => other !== card);
    if (this.#cards.length === 0) this.root.remove();
    else this.refreshSummary();
  }

  /** Redraws the summary after a card was added or finished. */
  refreshSummary(foldImmediately = false): void {
    clearTimeout(this.#foldTimer);
    const count = this.#cards.length;
    updateElement(this.#head, { hidden: count < 2 });
    updateElement(this.#undoAll, { hidden: this.#cards.filter((card) => card.isUndoable).length < 2 });
    this.#refreshPageRows();

    if (count < 2) {
      this.root.classList.remove(APPROVAL_CLASS.collapsed);
      return;
    }

    const summary = groupSummary(this.#cards.map((card) => card.outcome));

    setChildren(this.#head, [this.#doc.createTextNode(summary.text), icon(this.#doc, 'chevron', CARD_ICON_SIZE)]);
    // A new change can arrive in that moment, and it mustn't be folded away with the rest.

    if (summary.open > 0) {
      this.root.classList.remove(APPROVAL_CLASS.collapsed);
      this.root.classList.toggle(APPROVAL_CLASS.groupShowsAll, this.#isOpen);
      return;
    }

    const fold = () => {
      if (!this.#isOpen) this.root.classList.add(APPROVAL_CLASS.collapsed);
    };

    if (foldImmediately) fold();
    else this.#foldTimer = setTimeout(fold, COLLAPSE_MS);
  }

  /** Keep the original cards in order so each page retains its details and Undo. */
  #refreshPageRows(): void {
    const stale = new Set(this.#pageRows.keys());
    const appliedPage = (card: GroupedCard | undefined) =>
      card?.view.tool === 'create_page' && card.outcome === 'applied';

    for (let start = 0; start < this.#cards.length;) {
      const first = this.#cards[start];
      if (!first) break;

      let end = start + 1;

      if (appliedPage(first)) {
        while (appliedPage(this.#cards[end])) end++;
      }

      const older = first.outcome !== null && end < this.#cards.length;
      let folded = false;

      if (end - start > 1) {
        stale.delete(first);
        folded = this.#updatePageRow(first, end - start, older);
      }

      for (const card of this.#cards.slice(start, end)) {
        card.root.classList.toggle(APPROVAL_CLASS.pageChild, end - start > 1);
        card.root.classList.toggle(APPROVAL_CLASS.older, older);
        updateElement(card.root, { hidden: folded });
      }

      start = end;
    }

    for (const first of stale) {
      this.#pageRows.get(first)?.root.remove();
      this.#pageRows.delete(first);
    }
  }

  #updatePageRow(first: GroupedCard, count: number, older: boolean): boolean {
    const { root: row, title } = this.#pageRows.get(first) ?? this.#newPageRow(first);
    row.classList.toggle(APPROVAL_CLASS.older, older);

    const { verb, rest } = splitTitle(APPROVAL_TEXT.group.createPages(count));

    if (title.textContent !== verb + rest) {
      setChildren(title, [
        createElement(this.#doc, 'b', { className: APPROVAL_CLASS.verb, text: verb }),
        this.#doc.createTextNode(rest),
      ]);
    }

    return row.classList.contains(APPROVAL_CLASS.collapsed);
  }

  #newPageRow(first: GroupedCard) {
    const title = createElement(this.#doc, 'span', { className: APPROVAL_CLASS.title });
    const row = createElement(this.#doc, 'div', {
      className: [APPROVAL_CLASS.card, APPROVAL_CLASS.done, APPROVAL_CLASS.collapsed].join(' '),
    });
    const head = createButton(this.#doc, {
      className: APPROVAL_CLASS.head,
      title: APPROVAL_TEXT.groupToggleTitle,
      content: [
        title,
        createElement(this.#doc, 'span', {
          className: APPROVAL_CLASS.state,
          text: resolvedState('change', 'applied', ''),
        }),
        icon(this.#doc, 'chevron', CARD_ICON_SIZE),
      ],
      stopsPropagation: true,
      onClick: () => {
        const folded = row.classList.toggle(APPROVAL_CLASS.collapsed);
        setAttributes(head, { [DOM_ATTRIBUTE.ariaExpanded]: String(!folded) });
        animateOpening(this.root, 'rows', () => this.#refreshPageRows());
      },
    });
    setAttributes(head, { [DOM_ATTRIBUTE.ariaExpanded]: 'false' });
    row.append(createElement(this.#doc, 'div', { className: APPROVAL_CLASS.top, children: [head] }));
    first.root.before(row);
    const pageRow = { root: row, title };
    this.#pageRows.set(first, pageRow);
    return pageRow;
  }

  get #isOpen(): boolean {
    return this.root.classList.contains(APPROVAL_CLASS.groupOpen);
  }

  /** A closed group opens as a whole. One that still shows its newest card only gains or loses the older rows. */
  #toggle(): void {
    const { classList } = this.root;
    const isFinished = this.#cards.every((card) => card.outcome !== null);

    animateOpening(this.root, classList.contains(APPROVAL_CLASS.collapsed) ? 'section' : 'rows', () => {
      const isOpen = classList.toggle(APPROVAL_CLASS.groupOpen);
      classList.toggle(APPROVAL_CLASS.collapsed, !isOpen && isFinished);
      classList.toggle(APPROVAL_CLASS.groupShowsAll, isOpen || isFinished);
    });
  }
}
