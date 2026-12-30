import { createButton } from '../../shared/dom/buttons.ts';
import { createElement, updateElement, DOM_ATTRIBUTE, setAttributes } from '../../shared/dom/element.ts';
import { icon } from '../../shared/icon-library/index.ts';
import { EFFORT_LABEL, effortRows, modelRows, openMenu, picker } from '../../shared/popup-menu/index.ts';
import type { MenuRow, Picker } from '../../shared/popup-menu/index.ts';
import type {
  AutoApprove,
  ChatOptions,
  Effort,
  ModelChoice,
  ModelInfo,
  Prefs,
  ProviderInfo,
} from '../../contracts/plugin-contracts';
import type { SearchChoice } from '../../../../core/src/contracts/search-settings.ts';
import { readSearchModes } from '../../settings/search-modes/index.ts';
import type { SearchModes } from '../../settings/search-modes/index.ts';
import type { Tab } from '../../workspace/tab-layout/types';
import {
  ENGINE_CHEVRON_SIZE,
  MODEL_CONTROLS_CLASS,
  MODEL_CONTROLS_TEXT,
  REVIEW_EVERY_CHANGE,
} from './model-controls-constants.ts';
import {
  engineLabel,
  findModel,
  findProvider,
  hasFastMode,
  initialChoice,
  offeredEffort,
  reviewMode,
  webSearchState,
} from './model-controls-view.ts';
import { ContinueSettings } from './continue-settings.ts';
import { searchButton, searchChoiceOf } from './search-choice.ts';

const CLASS = MODEL_CONTROLS_CLASS;
const TEXT = MODEL_CONTROLS_TEXT;
const VERSIONED_OPUS = /^(?:Claude )?(Opus) \d+(?:\.\d+)*$/iu;

export type ModelControlsOptions = {
  doc: Document;
  /** The choices are kept on the tab, so they come back with it. */
  tab: Tab;
  isBrowserLocal: boolean;
  refreshModels?: () => Promise<boolean>;
  providers: () => readonly ProviderInfo[];
  preferences: () => Prefs;
  /** A model was picked from the menu. The chat decides whether it can switch, then calls `select`. */
  onPickModel: (choice: ModelChoice) => void;
  onFastChange: (isOn: boolean) => void;
  /** A choice on the tab changed and is worth saving. */
  onChange: () => void;
  openPluginSettings: () => void;
  openEngineControls: () => void;
  openSearchSettings: () => void;
  settingsMenu: () => MenuRow[];
};

/**
 * Which model answers this chat, and how: the model, effort and engine, web search, how it searches, fast mode, and how changes
 * are approved. The composer places these controls alongside its other actions.
 */
export class ModelControls {
  readonly searchSettings: HTMLButtonElement;
  readonly fast: HTMLButtonElement;
  #continue = new ContinueSettings();

  resetContinueMode() {
    this.#continue = new ContinueSettings();
  }

  get continueMode() {
    return this.#continue.choice(this.providerId);
  }

  continueMenu(edit?: () => void) {
    const { doc, providers } = this.#options;
    return this.#continue.rows({ doc, primary: this.providerId, providers: providers(), edit });
  }

  readonly engine: HTMLButtonElement;
  readonly settings: HTMLButtonElement;
  readonly #model: Picker;
  readonly #effortPicker: Picker;
  readonly #options: ModelControlsOptions;
  readonly #listeners = new AbortController();
  #choice: ModelChoice | null = null;
  #effort: Effort = 'auto';
  /** The provider last shown, to tell when a pick changed it. */
  #shownProviderId = '';

  constructor(options: ModelControlsOptions) {
    this.#options = options;
    this.#model = this.#createModelPicker();
    this.#effortPicker = this.#createEffortPicker();
    this.settings = createButton(options.doc, {
      className: CLASS.settings,
      title: TEXT.settings,
      icon: icon(options.doc, 'settings'),
      signal: this.#listeners.signal,
      onClick: () => openMenu(this.settings, this.#settingsRows()),
    });
    this.engine = this.#createEngineButton();
    this.fast = this.#createFastButton();
    this.searchSettings = this.#createSearchButton();
    // The browser engine has no web search and searches in one way only.
    updateElement(this.searchSettings, { hidden: options.isBrowserLocal });
    this.#paintControls();
  }

  get model(): HTMLButtonElement {
    return this.#model.root;
  }

  get effort(): HTMLButtonElement {
    return this.#effortPicker.root;
  }

  get choice(): ModelChoice | null {
    return this.#choice;
  }

  get providerId(): string {
    return this.#choice?.provider ?? '';
  }

  get modelId(): string {
    return this.#choice?.model ?? '';
  }

  get effortLevel(): Effort {
    return this.#effort;
  }

  get provider(): ProviderInfo | undefined {
    return findProvider(this.#options.providers(), this.#choice?.provider);
  }

  get modelInfo(): ModelInfo | undefined {
    return findModel(this.#options.providers(), this.#choice);
  }

  /** What this chat has set, or the defaults until it has. */
  get chatOptions(): ChatOptions {
    return this.#options.tab.options ?? this.#options.preferences().options ?? {};
  }

  /** True when the next message may search the web. */
  get searchesWeb(): boolean {
    return this.webSearch.isOn;
  }

  get searchModes(): SearchModes {
    return this.#options.preferences().searchModes ?? readSearchModes({});
  }

  /** How this chat searches. Null in browser-local chats, where nothing about it can be chosen. */
  get search(): SearchChoice | null {
    return this.#options.isBrowserLocal ? null : searchChoiceOf(this.#options.tab, this.searchModes, this.providerId);
  }

  setSearch(search: SearchChoice): void {
    this.setChatOptions({ ...this.chatOptions, search });
  }

  /** From its first message on, a chat keeps its search, whatever happens to the mode or to the default. */
  keepSearch(): void {
    const { search } = this;
    if (search) this.#options.tab.options = { ...this.chatOptions, search };
  }

  /** Shows this tab's model, or the default until it has one. */
  showTabChoice(): void {
    const { tab, providers, preferences } = this.#options;
    const defaults = preferences();
    const { providerId, choice } = initialChoice(providers(), {
      provider: tab.provider ?? defaults.provider,
      model: tab.model ?? defaults.model,
    });
    this.#choice = choice;
    this.#shownProviderId = providerId;
    this.#paintControls();
  }

  /** Switches this tab to a model. True when that changed the provider. */
  select(choice: ModelChoice): boolean {
    const isOtherProvider = choice.provider !== this.#shownProviderId;
    this.#choice = choice;
    this.#shownProviderId = choice.provider;
    this.#paintControls();
    this.saveChoicesToTab();
    return isOtherProvider;
  }

  /** Keeps the shown choices on the tab, which are also the starting point for new tabs. */
  saveChoicesToTab(): void {
    const { tab, onChange } = this.#options;
    tab.provider = this.providerId;
    tab.model = this.modelId;
    tab.effort = this.#effort;
    onChange();
  }

  setChatOptions(chatOptions: ChatOptions): void {
    this.#options.tab.options = chatOptions;
    this.paintOptions();
    this.#options.onChange();
  }

  /** What the plugin settings let every chat change without a card. */
  get globalAuto(): AutoApprove {
    if (this.#options.isBrowserLocal) return REVIEW_EVERY_CHANGE;

    return this.#options.preferences().chatApprovalDefaults ?? REVIEW_EVERY_CHANGE;
  }

  /** Call after the chat's settings changed elsewhere, so no control shows another chat's choice. */
  paintOptions(): void {
    this.#paintPermission();
    this.#paintSearch();
    this.#paintFast();
  }

  destroy(): void {
    this.#listeners.abort();
  }

  #createModelPicker(): Picker {
    const { doc, providers, onPickModel, openPluginSettings } = this.#options;
    return picker(doc, {
      className: CLASS.model,
      title: TEXT.model,
      refresh: this.#options.refreshModels,
      rows: () =>
        modelRows([...providers()], {
          current: this.#choice,
          choose: onPickModel,
          installLocal: openPluginSettings,
        }),
    });
  }

  #createEffortPicker(): Picker {
    const rows = (): MenuRow[] => effortRows(this.modelInfo, this.#effort, (effort) => this.#setEffort(effort));
    return picker(this.#options.doc, {
      className: CLASS.effort,
      title: TEXT.effort,
      rows,
    });
  }

  #createEngineButton(): HTMLButtonElement {
    const { doc, openEngineControls } = this.#options;
    return createButton(doc, {
      className: CLASS.engine,
      title: TEXT.engineTitle,
      signal: this.#listeners.signal,
      content: [
        icon(doc, 'engine'),
        createElement(doc, 'span', { text: TEXT.engineName }),
        icon(doc, 'chevron', ENGINE_CHEVRON_SIZE),
      ],
      onClick: openEngineControls,
    });
  }

  #createSearchButton(): HTMLButtonElement {
    return createButton(this.#options.doc, {
      className: CLASS.search,
      title: TEXT.search.withoutAgent,
      icon: icon(this.#options.doc, 'search'),
      signal: this.#listeners.signal,
      onClick: this.#options.openSearchSettings,
    });
  }

  #createFastButton(): HTMLButtonElement {
    return createButton(this.#options.doc, {
      className: CLASS.fast,
      title: TEXT.fastTitle,
      icon: icon(this.#options.doc, 'bolt'),
      pressed: false,
      signal: this.#listeners.signal,
      onClick: () => this.#toggleFast(),
    });
  }

  #toggleFast(): void {
    const isOn = this.chatOptions.fast !== true;
    this.setChatOptions({ ...this.chatOptions, fast: isOn });
    this.#options.onFastChange(isOn);
  }

  #setEffort(effort: Effort): void {
    this.#options.tab.effort = effort;
    this.#paintControls();
    this.saveChoicesToTab();
  }

  /** In narrow panes, Engine moves here too. */
  #settingsRows(): MenuRow[] {
    const { isBrowserLocal, openEngineControls, settingsMenu } = this.#options;
    const rows: MenuRow[] = [];

    if (!this.engine.getClientRects().length) {
      rows.push({
        kind: 'item',
        label: engineLabel(isBrowserLocal, this.providerId),
        name: 'engine',
        pick: openEngineControls,
      });
    }

    return [...rows, ...settingsMenu()];
  }

  #paintControls(): void {
    const { tab, preferences } = this.#options;
    const model = this.modelInfo;
    const choice = this.#choice;
    const label = model?.label ?? TEXT.noModel;
    this.#model.set(label, choice ? `${choice.provider}/${choice.model}` : '', VERSIONED_OPUS.exec(label)?.[1]);
    // A chat you never set an effort for starts at the settings page's Default effort.
    this.#effort = offeredEffort(model, tab.effort ?? preferences().effort);
    this.#effortPicker.set(EFFORT_LABEL[this.#effort], this.#effort);
    this.#paintEngine();
    this.paintOptions();
  }

  #paintEngine(): void {
    const label = engineLabel(this.#options.isBrowserLocal, this.providerId);
    updateElement(this.engine, { title: `${label} · ${TEXT.engineTitle}` });
    setAttributes(this.engine, { [DOM_ATTRIBUTE.ariaLabel]: label });
  }

  #paintPermission(): void {
    if (this.#options.isBrowserLocal) return;

    const { label, value } = reviewMode(this.globalAuto);
    updateElement(this.settings, { title: `${TEXT.settings} · ${label}`, dataset: { approval: value } });
  }

  /** Search is opt-out: a chat without a saved choice searches when its model can. */
  get webSearch(): ReturnType<typeof webSearchState> {
    return webSearchState(this.provider, this.chatOptions.web !== false);
  }

  #paintSearch(): void {
    if (!this.search) return;

    const { isOn, title, label } = searchButton(this.search, this.searchModes);
    updateElement(this.searchSettings, { title, dataset: { web: String(this.webSearch.isOn) } });
    this.searchSettings.classList.toggle(CLASS.on, isOn);
    setAttributes(this.searchSettings, { [DOM_ATTRIBUTE.ariaLabel]: label });
  }

  #paintFast(): void {
    const isOffered = hasFastMode(this.#choice);
    const isOn = isOffered && this.chatOptions.fast === true;
    updateElement(this.fast, { hidden: !isOffered });
    this.fast.classList.toggle(CLASS.on, isOn);
    setAttributes(this.fast, { [DOM_ATTRIBUTE.ariaPressed]: String(isOn) });
  }
}
