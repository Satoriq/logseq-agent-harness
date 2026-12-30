import { errorMessage } from '../../../../core/src/shared/errors.ts';
import type { PluginPrivacySnapshot, PluginPrivacySnapshotUpdater } from '../../engine/privacy-store/index.ts';
import { createButton } from '../../shared/dom/buttons.ts';
import { Component } from '../../shared/dom/component.ts';
import { updateElement, createElement, DOM_ATTRIBUTE } from '../../shared/dom/element.ts';
import { PRIVACY_KEY, privateIsOff } from '../plugin-settings-schema/index.ts';
import { watchSettingsSection } from '../settings-section/index.ts';
import type { SettingsSection } from '../settings-section/index.ts';
import { HidingRuleList } from './hiding-rule-list.ts';
import { PRIVACY_CARD_CLASS, PRIVACY_CARD_LIMIT, PRIVACY_CARD_TEXT } from './native-privacy-settings-constants.ts';
import { createAddField, PillList } from './pill-list.ts';
import {
  addBannedWord,
  addHidingRule,
  addSharedRule,
  hidingRules,
  removeBannedWord,
  removeSharedRule,
  replaceStaticRules,
  ruleLines,
  setHiddenFrom,
} from './privacy-policy-edits.ts';

export type NativePrivacySettingsOptions = {
  activeGraph: () => Promise<string | null>;
  loadPolicy: (graph: string) => Promise<PluginPrivacySnapshot>;
  updatePolicy: (graph: string, update: PluginPrivacySnapshotUpdater) => Promise<PluginPrivacySnapshot>;
};

/**
 * The graph's privacy policy on Logseq's settings page: which notes to hide from which models, an optional list of
 * the only notes cloud models may read, banned words, and the older deny/allow lists where a graph has them. Edits go to this plugin's storage for this one graph, never to the notes.
 */
export class NativePrivacySettings extends Component {
  readonly #doc: Document;
  readonly #graph: string;
  readonly #options: NativePrivacySettingsOptions;
  readonly #rules: HidingRuleList;
  readonly #newRule: HTMLInputElement;
  readonly #privateNotice: HTMLDivElement;
  readonly #shared: PillList;
  readonly #sharedSection: HTMLDetailsElement;
  readonly #bannedWords: PillList;
  readonly #deny: HTMLTextAreaElement;
  readonly #allow: HTMLTextAreaElement;
  readonly #saveStatic: HTMLButtonElement;
  readonly #staticSection: HTMLElement;
  readonly #error: HTMLDivElement;
  #snapshot: PluginPrivacySnapshot | null = null;
  #isSaving = false;

  constructor(doc: Document, graph: string, options: NativePrivacySettingsOptions) {
    super(createElement(doc, 'section', { className: PRIVACY_CARD_CLASS.card, dataset: { graph } }));
    this.#doc = doc;
    this.#graph = graph;
    this.#options = options;
    const { signal } = this;
    this.#rules = new HidingRuleList(doc, {
      change: (rule, hiddenFrom) => void this.#saveRules(setHiddenFrom(rule, hiddenFrom)),
      signal,
    });
    this.#newRule = createAddField(doc, {
      className: PRIVACY_CARD_CLASS.input,
      placeholder: PRIVACY_CARD_TEXT.rulePlaceholder,
      label: PRIVACY_CARD_TEXT.ruleLabel,
      submit: (text) => this.#saveTyped(text, addHidingRule),
      signal,
    });
    this.#privateNotice = createElement(doc, 'div', { className: PRIVACY_CARD_CLASS.warning });
    this.#shared = new PillList(doc, {
      placeholder: PRIVACY_CARD_TEXT.sharedPlaceholder,
      label: PRIVACY_CARD_TEXT.sharedLabel,
      submit: (text) => this.#saveTyped(text, addSharedRule),
      signal,
    });
    this.#sharedSection = this.#createSharedSection();
    this.#bannedWords = new PillList(doc, {
      placeholder: PRIVACY_CARD_TEXT.bannedPlaceholder,
      label: PRIVACY_CARD_TEXT.bannedLabel,
      submit: (text) => this.#saveTyped(text, addBannedWord),
      signal,
    });
    this.#deny = this.#createRulesField(PRIVACY_CARD_TEXT.denyPlaceholder, PRIVACY_CARD_TEXT.denyLabel);
    this.#allow = this.#createRulesField(PRIVACY_CARD_TEXT.allowPlaceholder, PRIVACY_CARD_TEXT.allowLabel);
    this.#saveStatic = createButton(doc, {
      className: PRIVACY_CARD_CLASS.button,
      label: PRIVACY_CARD_TEXT.saveStatic,
      signal,
      onClick: () => this.#saveStaticRules(),
    });
    this.#staticSection = this.#createStaticSection();
    this.#error = createElement(doc, 'div', {
      className: PRIVACY_CARD_CLASS.error,
      attributes: { [DOM_ATTRIBUTE.role]: 'alert' },
    });
    this.root.append(...this.#createLayout());
    this.#loadRules();
  }

  #createLayout(): HTMLElement[] {
    const hint = (text: string) => createElement(this.#doc, 'div', { className: PRIVACY_CARD_CLASS.hint, text });
    return [
      createElement(this.#doc, 'div', { className: PRIVACY_CARD_CLASS.title, text: PRIVACY_CARD_TEXT.rulesTitle }),
      this.#rules.root,
      this.#newRule,
      this.#privateNotice,
      hint(PRIVACY_CARD_TEXT.ruleKinds),
      this.#sharedSection,
      this.#createSection(PRIVACY_CARD_TEXT.bannedTitle, PRIVACY_CARD_TEXT.bannedHint, [this.#bannedWords.root]),
      this.#staticSection,
      hint(PRIVACY_CARD_TEXT.storedFor(this.#graph)),
      this.#error,
    ];
  }

  #createSection(title: string, hint: string, controls: HTMLElement[]): HTMLElement {
    return createElement(this.#doc, 'div', {
      className: PRIVACY_CARD_CLASS.section,
      children: [
        createElement(this.#doc, 'div', { className: PRIVACY_CARD_CLASS.title, text: title }),
        createElement(this.#doc, 'div', { className: PRIVACY_CARD_CLASS.hint, text: hint }),
        ...controls,
      ],
    });
  }

  /** Folded while it is not used: most graphs only hide some notes. */
  #createSharedSection(): HTMLDetailsElement {
    return createElement(this.#doc, 'details', {
      className: PRIVACY_CARD_CLASS.section,
      children: [
        createElement(this.#doc, 'summary', {
          className: PRIVACY_CARD_CLASS.title,
          text: PRIVACY_CARD_TEXT.sharedTitle,
        }),
        createElement(this.#doc, 'div', { className: PRIVACY_CARD_CLASS.hint, text: PRIVACY_CARD_TEXT.sharedHint }),
        this.#shared.root,
      ],
    });
  }

  /** Hidden until a graph turns out to have such rules. */
  #createStaticSection(): HTMLElement {
    const section = this.#createSection(PRIVACY_CARD_TEXT.staticTitle, PRIVACY_CARD_TEXT.staticHint, [
      this.#deny,
      this.#allow,
      this.#saveStatic,
    ]);
    section.hidden = true;
    return section;
  }

  #createRulesField(placeholder: string, label: string): HTMLTextAreaElement {
    return createElement(this.#doc, 'textarea', {
      className: PRIVACY_CARD_CLASS.input,
      attributes: {
        [DOM_ATTRIBUTE.rows]: PRIVACY_CARD_LIMIT.ruleRows,
        [DOM_ATTRIBUTE.placeholder]: placeholder,
        [DOM_ATTRIBUTE.ariaLabel]: label,
      },
    });
  }

  #loadRules(): void {
    this.#options.loadPolicy(this.#graph).then(
      (snapshot) => {
        this.#snapshot = snapshot;
        this.#sharedSection.open = snapshot.pills.cloud.length > 0;
        this.#renderRules();
      },
      (error: unknown) => this.#showError(errorMessage(error, PRIVACY_CARD_TEXT.loadFailed)),
    );
  }

  /** Enter in a field does nothing while it is empty or until the policy has loaded. */
  #saveTyped(text: string, edit: (text: string) => PluginPrivacySnapshotUpdater): Promise<boolean> | null {
    const typed = text.trim();
    return typed === '' || !this.#snapshot ? null : this.#saveRules(edit(typed));
  }

  /** Reads the fields now: once saving starts, the redraw puts the stored rules back into them. */
  #saveStaticRules(): void {
    void this.#saveRules(replaceStaticRules(ruleLines(this.#deny.value), ruleLines(this.#allow.value)));
  }

  async #saveRules(update: PluginPrivacySnapshotUpdater): Promise<boolean> {
    if (this.#isSaving || !this.#snapshot) return false;

    this.#isSaving = true;
    this.#renderRules();

    try {
      if ((await this.#options.activeGraph()) !== this.#graph) throw new Error(PRIVACY_CARD_TEXT.graphChanged);

      this.#snapshot = await this.#options.updatePolicy(this.#graph, update);
      this.#showError('');
      return true;
    } catch (error) {
      this.#showError(errorMessage(error, PRIVACY_CARD_TEXT.saveFailed));
      return false;
    } finally {
      this.#isSaving = false;
      this.#renderRules();
    }
  }

  #showError(text: string): void {
    if (!this.signal.aborted) updateElement(this.#error, { text });
  }

  #renderRules(): void {
    const snapshot = this.#snapshot;
    if (!snapshot || this.signal.aborted) return;

    this.#rules.show(hidingRules(snapshot.pills), this.#isSaving);
    this.#shared.show(snapshot.pills.cloud, (rule) => void this.#saveRules(removeSharedRule(rule)));
    this.#bannedWords.show(snapshot.bannedWords, (word) => void this.#saveRules(removeBannedWord(word)));
    updateElement(this.#privateNotice, { text: privateIsOff(snapshot.pills) ? PRIVACY_CARD_TEXT.privateIsOpen : '' });
    this.#renderStaticRules(snapshot);

    for (const control of [this.#newRule, this.#shared.input, this.#bannedWords.input, this.#deny, this.#allow]) {
      const field = control;
      field.disabled = this.#isSaving;
    }

    this.#saveStatic.disabled = this.#isSaving;
  }

  /** Shown only for a graph that has such rules. A field being edited keeps what the user typed. */
  #renderStaticRules(snapshot: PluginPrivacySnapshot): void {
    const { deny, allow } = snapshot.staticRules;
    if (deny.length + allow.length > 0) this.#staticSection.hidden = false;

    const fields: readonly [HTMLTextAreaElement, readonly string[]][] = [
      [this.#deny, deny],
      [this.#allow, allow],
    ];

    for (const [control, rules] of fields) {
      const field = control;
      if (this.#doc.activeElement !== field) field.value = rules.join('\n');
    }
  }
}

/** Mounts the active graph's privacy policy below the privacy heading; a graph change replaces it. */
export function watchNativePrivacy(doc: Document, options: NativePrivacySettingsOptions): SettingsSection {
  return watchSettingsSection({
    doc,
    headingKey: PRIVACY_KEY,
    identity: options.activeGraph,
    create: (graph) => new NativePrivacySettings(doc, graph, options),
  });
}
