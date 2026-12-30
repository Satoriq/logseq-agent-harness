import type { ProviderInfo } from '../../contracts/plugin-contracts.ts';
import { SEARCH_MODE } from '../../../../core/src/contracts/search-settings.ts';
import type { SearchChoice, SearchSettings } from '../../../../core/src/contracts/search-settings.ts';
import {
  canAddMode,
  choiceOf,
  findMode,
  isBuiltInMode,
  isSameSearch,
  withChangedMode,
  withNewMode,
  withoutMode,
} from '../../settings/search-modes/index.ts';
import type { SearchMode, SearchModes } from '../../settings/search-modes/index.ts';
import { MAX_CUSTOM_MODES, MAX_MODE_NAME_CHARS } from '../../settings/search-modes/search-modes-constants.ts';
import { createButton } from '../../shared/dom/buttons.ts';
import { createElement, setChildren } from '../../shared/dom/element.ts';
import { listen } from '../../shared/dom/events.ts';
import { keepFocus } from '../../shared/dom/keep-focus.ts';
import { createStatusLine } from '../../shared/dom/status-line.ts';
import { ModalDialog } from '../../shared/modal-dialog/index.ts';
import { closeMenu } from '../../shared/popup-menu/index.ts';
import type { MenuRow } from '../../shared/popup-menu/index.ts';
import type { WebSearchState } from '../model-controls/model-controls-view.ts';
import { JOBS_CLASS } from '../jobs-dialog/jobs-dialog-constants.ts';
import { CHAT_OPTIONS_CLASS } from '../chat-options-dialog-constants.ts';
import type { PromptPort } from '../mode-prompt.ts';
import { settingsChoice, settingsInput, stackedField } from '../settings-field.ts';
import { searchFields } from './search-fields.ts';
import {
  SEARCH_SETTINGS_CLASS,
  SEARCH_SETTINGS_KEY,
  SEARCH_SETTINGS_TEXT,
} from './search-settings-dialog-constants.ts';

const CLASS = SEARCH_SETTINGS_CLASS;
const TEXT = SEARCH_SETTINGS_TEXT;

export type SearchSettingsDialogOptions = {
  providers: readonly ProviderInfo[];
  doc: Document;
  host: HTMLElement;
  modes: () => SearchModes;
  web: () => WebSearchState;
  setWeb: (enabled: boolean) => void;
  /** Null where the modes can only be picked, as in the Logseq AI app. */
  saveModes: ((modes: SearchModes) => void) | null;
  /** How the chat searches now. */
  search: () => SearchChoice;
  /** Keeps it for this chat. */
  setSearch: (search: SearchChoice) => void;
  prompts: PromptPort | null;
};

/** How one chat searches. Each change counts at once for this chat; the modes change only with their own buttons. */
class SearchSettingsDialog {
  readonly #options: SearchSettingsDialogOptions;
  readonly #modal: ModalDialog;

  constructor(options: SearchSettingsDialogOptions) {
    this.#options = options;
    this.#modal = new ModalDialog({
      ...{ document: options.doc, host: options.host, label: TEXT.title, title: TEXT.title, closeTitle: TEXT.close },
      instanceKey: SEARCH_SETTINGS_KEY,
      onClose: closeMenu,
    });
  }

  open(): void {
    this.#render();
    this.#modal.open();
  }

  get #mode(): SearchMode | undefined {
    return findMode(this.#options.modes(), this.#options.search().mode);
  }

  get #isChanged(): boolean {
    const mode = this.#mode;
    const { settings } = this.#options.search();
    return !mode || !isSameSearch(choiceOf(mode, settings).settings, settings);
  }

  #patch(patch: Partial<SearchSettings>): void {
    const { mode, settings } = this.#options.search();
    // Keep custom limits when switching the separate agent on or off.
    let selected = mode;
    if (patch.agent && mode === SEARCH_MODE.normal) selected = SEARCH_MODE.kraken;
    if (patch.agent === false && mode === SEARCH_MODE.kraken) selected = SEARCH_MODE.normal;

    this.#options.setSearch({ mode: selected, settings: { ...settings, ...patch } });
  }

  #render(): void {
    const { doc, prompts, search } = this.#options;
    const fields = searchFields({
      providers: this.#options.providers,
      ...{ doc, prompts, signal: this.#modal.lifecycleSignal, settings: search().settings },
      currentSettings: () => search().settings,
      limitsOpen: this.#modal.body.querySelector<HTMLDetailsElement>(`.${CLASS.agentLimits}`)?.open ?? true,
      web: this.#options.web(),
      setWeb: (enabled) => {
        this.#options.setWeb(enabled);
        this.#render();
      },
      typed: (patch) => {
        this.#patch(patch);
        this.#renderFooter();
      },
      change: (patch) => {
        this.#patch(patch);
        this.#render();
      },
      reject: (problem) => this.#showNotice(createStatusLine(doc, problem, 'bad')),
    });
    keepFocus(this.#modal.body, () => setChildren(this.#modal.body, [this.#modeField(), this.#nameField(), ...fields]));
    this.#renderFooter();
  }

  // ---------- the mode ----------

  #modeField(): HTMLElement {
    const shown = this.#mode?.name ?? TEXT.ownSettings;
    const { doc, search } = this.#options;
    return settingsChoice(doc, {
      ...{ label: TEXT.mode, hint: TEXT.modeHint, shown, value: search().mode },
      rows: () => this.#modeRows(),
    });
  }

  #modeRows(): MenuRow[] {
    const { modes, search, saveModes } = this.#options;
    const { list, defaultId } = modes();
    const rows = list.map((mode): MenuRow => ({
      ...{ kind: 'item', label: mode.name, value: mode.id, on: mode.id === search().mode },
      ...(mode.id === defaultId ? { detail: TEXT.defaultDetail } : {}),
      pick: () => this.#pick(mode),
    }));
    return saveModes ? [this.#addRow(), ...rows] : rows;
  }

  #addRow(): MenuRow {
    const canAdd = canAddMode(this.#options.modes());
    return {
      ...{ kind: 'item', label: TEXT.addMode, disabled: !canAdd, pick: () => this.#addMode() },
      detail: canAdd ? TEXT.addModeDetail : TEXT.modesFull(MAX_CUSTOM_MODES),
    };
  }

  #pick(mode: SearchMode): void {
    this.#options.setSearch(choiceOf(mode, this.#options.search().settings));
    this.#render();
  }

  #addMode(): void {
    const { doc, modes, saveModes, search } = this.#options;
    const added = withNewMode(modes(), { id: crypto.randomUUID(), settings: search().settings });
    saveModes?.(added.modes);
    this.#pick(added.mode);
    // The name is the first thing to type, so it replaces the one that was filled in.
    const name = this.#modal.body.querySelector<HTMLInputElement>(`input[aria-label="${TEXT.name}"]`);
    doc.defaultView?.requestAnimationFrame(() => name?.select());
  }

  /** Only the user's own modes have a name to change. */
  #nameField(): HTMLElement | null {
    const { doc, saveModes, modes } = this.#options;
    const mode = this.#mode;
    if (!saveModes || !mode || isBuiltInMode(mode.id)) return null;

    const control = settingsInput(doc, { label: TEXT.name, type: 'text', maxLength: MAX_MODE_NAME_CHARS });
    control.value = mode.name;

    const rename = (): void => {
      const name = control.value.trim();
      if (!name) return;

      saveModes(withChangedMode(modes(), mode.id, { name }));
      this.#modal.body.firstElementChild?.replaceWith(this.#modeField());
      this.#renderFooter();
    };

    // Nothing is drawn again here: a click that takes the focus away would miss what it was aimed at.
    const restoreName = (): void => {
      control.value = this.#mode?.name ?? control.value;
    };

    listen({ target: control, type: 'input', listener: rename, signal: this.#modal.lifecycleSignal });
    listen({ target: control, type: 'blur', listener: restoreName, signal: this.#modal.lifecycleSignal });
    return stackedField(doc, { label: TEXT.name, control });
  }

  // ---------- the bottom ----------

  #showNotice(line: HTMLElement): void {
    setChildren(this.#modal.notice, [line]);
  }

  #renderFooter(): void {
    const { doc, saveModes } = this.#options;
    const mode = this.#mode;
    const difference = mode ? TEXT.changed(mode.name) : TEXT.noMode;
    this.#showNotice(createStatusLine(doc, this.#isChanged ? difference : TEXT.scope));
    keepFocus(this.#modal.actions, () =>
      setChildren(this.#modal.actions, [
        saveModes && mode && this.#defaultBox(mode, saveModes),
        saveModes && mode && !isBuiltInMode(mode.id) && this.#deleteButton(mode, saveModes),
        ...(this.#isChanged ? this.#changeButtons(mode) : []),
      ]),
    );
  }

  #defaultBox(mode: SearchMode, saveModes: (modes: SearchModes) => void): HTMLElement {
    const { doc, modes } = this.#options;
    const isDefault = modes().defaultId === mode.id;
    const box = createElement(doc, 'input', { attributes: { type: 'checkbox', 'aria-label': TEXT.default } });
    box.checked = isDefault;
    // One mode is always the default. Normal is what remains when no other one is.
    box.disabled = isDefault && mode.id === SEARCH_MODE.normal;

    const handleChange = (): void => {
      saveModes({ ...modes(), defaultId: box.checked ? mode.id : SEARCH_MODE.normal });
      this.#renderFooter();
    };

    listen({ target: box, type: 'change', listener: handleChange, signal: this.#modal.lifecycleSignal });
    return createElement(doc, 'label', {
      className: CLASS.defaultMode,
      title: TEXT.defaultTitle,
      children: [box, createElement(doc, 'span', { text: TEXT.default })],
    });
  }

  #deleteButton(mode: SearchMode, saveModes: (modes: SearchModes) => void): HTMLButtonElement {
    return this.#button({
      ...{ label: TEXT.delete, title: TEXT.deleteTitle },
      onClick: () => {
        saveModes(withoutMode(this.#options.modes(), mode.id));
        this.#render();
      },
    });
  }

  #changeButtons(mode: SearchMode | undefined): (HTMLElement | null)[] {
    const { modes, saveModes, search } = this.#options;
    const reset = mode
      ? this.#button({ label: TEXT.reset, title: TEXT.resetTitle(mode.name), onClick: () => this.#pick(mode) })
      : null;

    if (!saveModes) return [reset];

    if (!mode || isBuiltInMode(mode.id)) {
      const isFull = !canAddMode(modes());
      const title = isFull ? TEXT.modesFull(MAX_CUSTOM_MODES) : TEXT.addModeDetail;
      const add = this.#button({ label: TEXT.saveAsNew, title, onClick: () => this.#addMode() });
      add.disabled = isFull;
      const { chatAnswers } = search().settings;
      const saveLimit =
        mode && chatAnswers !== mode.settings.chatAnswers
          ? this.#button({
              label: TEXT.saveAnswerLimit,
              title: TEXT.saveAnswerLimitTitle,
              onClick: () => {
                const current = modes();
                const list = current.list.map((entry) =>
                  isBuiltInMode(entry.id) ? { ...entry, settings: { ...entry.settings, chatAnswers } } : entry,
                );
                saveModes({ ...current, list });
                this.#renderFooter();
              },
            })
          : null;
      return [reset, saveLimit, add];
    }

    const save = createButton(this.#options.doc, {
      ...{ className: CHAT_OPTIONS_CLASS.primaryAction, label: TEXT.save(mode.name), title: TEXT.saveTitle },
      onClick: () => {
        saveModes(withChangedMode(modes(), mode.id, { settings: search().settings }));
        this.#render();
      },
    });
    return [reset, save];
  }

  #button(options: { label: string; title: string; onClick: () => void }): HTMLButtonElement {
    return createButton(this.#options.doc, { className: JOBS_CLASS.secondaryButton, ...options });
  }
}

/** Opened with the Search button in the composer. */
export function openSearchSettingsDialog(options: SearchSettingsDialogOptions): void {
  new SearchSettingsDialog(options).open();
}
