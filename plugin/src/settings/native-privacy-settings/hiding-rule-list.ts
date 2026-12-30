import { createButton } from '../../shared/dom/buttons.ts';
import { classNames } from '../../shared/dom/class-names.ts';
import { createElement, DOM_ATTRIBUTE, setChildren } from '../../shared/dom/element.ts';
import { listen } from '../../shared/dom/events.ts';
import { icon } from '../../shared/icon-library/index.ts';
import { PRIVACY_CARD_CLASS, PRIVACY_CARD_LIMIT, PRIVACY_CARD_TEXT } from './native-privacy-settings-constants.ts';
import { isSameRule } from './privacy-policy-edits.ts';
import type { HiddenFrom, HidingRule } from './privacy-policy-edits.ts';

const HIDDEN_FROM_NOBODY: HiddenFrom = { local: false, cloud: false };

type BoxOptions = { label: string; name: string; isChecked: boolean; isDisabled: boolean };

type HidingRuleListOptions = {
  change: (rule: string, hiddenFrom: HiddenFrom) => void;
  signal: AbortSignal;
};

/**
 * One row per rule with a box for local and one for cloud models. A rule with both boxes empty hides nothing, so it
 * is not stored; its row stays while the card is open, so a wrong click is easy to take back.
 */
export class HidingRuleList {
  readonly root: HTMLDivElement;
  readonly #doc: Document;
  readonly #options: HidingRuleListOptions;
  /** Rules whose boxes the user emptied here. */
  #emptied: string[] = [];
  /** The rows are rebuilt with every change; their listeners go with them. */
  #rowsLifecycle = new AbortController();

  constructor(doc: Document, options: HidingRuleListOptions) {
    this.#doc = doc;
    this.#options = options;
    this.root = createElement(doc, 'div', { className: PRIVACY_CARD_CLASS.rules });
    options.signal.addEventListener('abort', () => this.#rowsLifecycle.abort(), { once: true });
  }

  show(stored: readonly HidingRule[], isDisabled: boolean): void {
    // While an emptied rule is being saved it is still stored: its row must not come twice.
    const emptied = this.#emptied.filter((rule) => !stored.some((row) => isSameRule(row.rule, rule)));
    const rows = [...stored, ...emptied.map((rule) => ({ rule, hiddenFrom: HIDDEN_FROM_NOBODY }))].sort(
      (first, second) => first.rule.localeCompare(second.rule),
    );
    const focused = this.#focusedControl();
    this.#rowsLifecycle.abort();
    this.#rowsLifecycle = new AbortController();
    setChildren(
      this.root,
      rows.map((row) => this.#createRow(row, isDisabled)),
    );
    if (focused !== undefined) this.#control(focused)?.focus();
  }

  /** A rebuilt row must not take the keyboard out of the box that was just changed. */
  #focusedControl(): string | undefined {
    const active = this.#doc.activeElement;
    return active && this.root.contains(active)
      ? (active.getAttribute(DOM_ATTRIBUTE.ariaLabel) ?? undefined)
      : undefined;
  }

  #control(name: string): HTMLElement | undefined {
    return [...this.root.querySelectorAll<HTMLElement>('input, button')].find(
      (control) => control.getAttribute(DOM_ATTRIBUTE.ariaLabel) === name,
    );
  }

  #createRow({ rule, hiddenFrom }: HidingRule, isDisabled: boolean): HTMLElement {
    const isEmpty = !hiddenFrom.local && !hiddenFrom.cloud;
    const local = this.#createBox({
      ...{ label: PRIVACY_CARD_TEXT.localModels, name: PRIVACY_CARD_TEXT.hideFromLocal(rule), isDisabled },
      isChecked: hiddenFrom.local,
    });
    const cloud = this.#createBox({
      ...{ label: PRIVACY_CARD_TEXT.cloudModels, name: PRIVACY_CARD_TEXT.hideFromCloud(rule) },
      isChecked: hiddenFrom.cloud,
      isDisabled: isDisabled || hiddenFrom.local,
    });
    const { signal } = this.#rowsLifecycle;

    const change = (): void => {
      const ticked = { local: local.box.checked, cloud: cloud.box.checked };
      this.#forgetEmptied(rule);
      if (!ticked.local && !ticked.cloud) this.#emptied.push(rule);

      this.#options.change(rule, ticked);
    };

    for (const { box } of [local, cloud]) listen({ target: box, type: 'change', listener: change, signal });

    return createElement(this.#doc, 'div', {
      className: PRIVACY_CARD_CLASS.rule,
      children: [
        createElement(this.#doc, 'span', {
          className: classNames(PRIVACY_CARD_CLASS.ruleName, { [PRIVACY_CARD_CLASS.ruleOff]: isEmpty }),
          text: rule,
        }),
        local.label,
        cloud.label,
        this.#createRemoveButton(rule, isDisabled),
        isEmpty &&
          createElement(this.#doc, 'span', {
            className: PRIVACY_CARD_CLASS.ruleWarning,
            text: PRIVACY_CARD_TEXT.hidesNothing,
          }),
      ],
    });
  }

  #forgetEmptied(rule: string): void {
    this.#emptied = this.#emptied.filter((emptied) => !isSameRule(emptied, rule));
  }

  #createBox({ label, name, isChecked, isDisabled }: BoxOptions): { box: HTMLInputElement; label: HTMLElement } {
    const box = createElement(this.#doc, 'input', {
      className: PRIVACY_CARD_CLASS.checkbox,
      attributes: { [DOM_ATTRIBUTE.type]: 'checkbox', [DOM_ATTRIBUTE.ariaLabel]: name },
    });
    box.checked = isChecked;
    box.disabled = isDisabled;
    const text = this.#doc.createTextNode(label);
    return {
      box,
      label: createElement(this.#doc, 'label', { className: PRIVACY_CARD_CLASS.ruleBox, children: [box, text] }),
    };
  }

  #createRemoveButton(rule: string, disabled: boolean): HTMLButtonElement {
    return createButton(this.#doc, {
      className: PRIVACY_CARD_CLASS.pillRemove,
      title: PRIVACY_CARD_TEXT.removePill(rule),
      icon: icon(this.#doc, 'close', PRIVACY_CARD_LIMIT.pillIconPx),
      disabled,
      signal: this.#rowsLifecycle.signal,
      onClick: () => {
        this.#forgetEmptied(rule);
        this.#options.change(rule, HIDDEN_FROM_NOBODY);
      },
    });
  }
}
