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
import type { Tab } from '../../workspace/tab-layout/types';
import {
  ENGINE_CHEVRON_SIZE,
  MODEL_CONTROLS_CLASS,
  MODEL_CONTROLS_TEXT,
  REVIEW_EVERY_CHANGE,
} from './model-controls-constants.ts';
import {
  approvalSummary,
  engineLabel,
  findModel,
  findProvider,
  hasFastMode,
  initialChoice,
  offeredEffort,
  webSearchButton,
} from './model-controls-view.ts';
import { permissionRows } from './permission-rows.ts';
import { KrakenButton } from './kraken-button.ts';
import { PlannerButton } from './planner-button.ts';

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
  openChatSettings: () => void;
  openKrakenSettings: () => void;
  settingsMenu: () => MenuRow[];
};

/**
 * Which model answers this chat, and how: the model, effort and engine, web search, Kraken mode, fast mode, and how changes
 * are approved. The composer places these controls alongside its other actions.
 */
export class ModelControls {
  readonly web: HTMLButtonElement;
  readonly fast: HTMLButtonElement;
  readonly #kraken: KrakenButton;
  readonly #planner: PlannerButton;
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
    this.web = this.#createWebButton();
    this.fast = this.#createFastButton();
    const agent = { doc: options.doc, signal: this.#listeners.signal, isBrowserLocal: options.isBrowserLocal };
    this.#kraken = new KrakenButton({ ...agent, openSettings: options.openKrakenSettings });
    this.#planner = new PlannerButton(agent);
    // The browser engine has no web search, and each of its changes is always reviewed.
    updateElement(this.web, { hidden: options.isBrowserLocal });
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
    return this.#webButton().isOn;
  }

  /** True when Kraken goes through the linked notes, and the web, before the next message is answered. */
  get sendsKraken(): boolean {
    return this.#kraken.isOn;
  }

  get kraken(): HTMLButtonElement {
    return this.#kraken.root;
  }

  get plan(): HTMLButtonElement {
    return this.#planner.root;
  }

  /** True when a separate agent plans the next message before it is worked on. */
  get plansFirst(): boolean {
    return this.#planner.isOn;
  }

  /** Kraken and the planner were for the message that was just sent. */
  clearOneTimeChoices(): void {
    this.#kraken.set(false);
    this.#planner.set(false);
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

  /** The Bridge's setting, in force while this chat has none of its own. */
  get globalAuto(): AutoApprove {
    if (this.#options.isBrowserLocal) return REVIEW_EVERY_CHANGE;

    return this.#options.preferences().chatApprovalDefaults ?? REVIEW_EVERY_CHANGE;
  }

  /** Call after the chat's settings changed elsewhere, so no control shows another chat's choice. */
  paintOptions(): void {
    this.#paintPermission();
    this.#paintWeb();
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
        createElement(doc, 'span', { text: TEXT.engineButton }),
        icon(doc, 'chevron', ENGINE_CHEVRON_SIZE),
      ],
      onClick: openEngineControls,
    });
  }

  #createWebButton(): HTMLButtonElement {
    return createButton(this.#options.doc, {
      className: CLASS.web,
      title: TEXT.web.title,
      icon: icon(this.#options.doc, 'globe'),
      pressed: false,
      signal: this.#listeners.signal,
      onClick: () => this.setChatOptions({ ...this.chatOptions, web: !this.searchesWeb }),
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

  /** Approval always lives in Settings. In narrow panes, Engine moves here too. */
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

    if (!isBrowserLocal) {
      rows.push(
        ...permissionRows({
          ...{ own: this.chatOptions.auto, global: this.globalAuto, openChatSettings: this.#options.openChatSettings },
          choose: (auto) => this.setChatOptions({ ...this.chatOptions, auto }),
        }),
      );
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

    const { label, value } = approvalSummary(this.chatOptions.auto, this.globalAuto);
    updateElement(this.settings, { title: `${TEXT.settings} · ${label}`, dataset: { approval: value } });
  }

  /** Search is opt-out: a chat without a saved choice searches when its model can. */
  #webButton(): ReturnType<typeof webSearchButton> {
    return webSearchButton(this.provider, this.chatOptions.web !== false);
  }

  #paintWeb(): void {
    const { isAvailable, isOn, title, label } = this.#webButton();
    this.web.disabled = !isAvailable;
    this.web.classList.toggle(CLASS.on, isOn);
    this.web.classList.toggle(CLASS.unavailable, !isAvailable);
    this.web.title = title;
    setAttributes(this.web, { [DOM_ATTRIBUTE.ariaPressed]: String(isOn), [DOM_ATTRIBUTE.ariaLabel]: label });
  }

  #paintFast(): void {
    const isOffered = hasFastMode(this.#choice);
    const isOn = isOffered && this.chatOptions.fast === true;
    updateElement(this.fast, { hidden: !isOffered });
    this.fast.classList.toggle(CLASS.on, isOn);
    setAttributes(this.fast, { [DOM_ATTRIBUTE.ariaPressed]: String(isOn) });
  }
}
