import type { HelperOverview, HelperSettings } from '../../../../core/src/contracts/helper-app.ts';
import { DEFAULT_HELPER_SETTINGS } from '../../../../core/src/contracts/helper-app.ts';
import { wait } from '../../shared/wait.ts';
import { Component } from '../../shared/dom/component.ts';
import { createElement, setChildren } from '../../shared/dom/element.ts';
import { createStatusLine } from '../../shared/dom/status-line.ts';
import { isMacOS } from '../../shared/dom/system.ts';
import type { OrchestratorClient } from '../../transport/orchestrator-client/index.ts';
import {
  cleanKeys,
  DEFAULT_KEYS,
  DEFAULT_TAB_MODIFIER,
  keyName,
  readableKeyName,
  settingForKeyName,
  TAB_MODIFIERS,
} from '../keyboard-shortcuts/index.ts';
import type { PrefStore } from '../persisted-preferences/types.ts';
import { KEYBOARD_HEADING_KEY } from '../plugin-settings-schema/index.ts';
import { alwaysShown, watchSettingsSection } from '../settings-section/index.ts';
import type { SettingsSection } from '../settings-section/index.ts';
import { readableGlobalShortcut, readGlobalShortcut } from '../shortcut-field/global-shortcuts.ts';
import { ShortcutField } from '../shortcut-field/index.ts';
import type { ShortcutFieldOptions } from '../shortcut-field/index.ts';
import { createCombinationSwitch } from './combination-switch.ts';
import {
  GLOBAL_SHORTCUTS,
  KEYBOARD_CARD_CLASS as CLASS,
  KEYBOARD_CARD_TEXT as TEXT,
  PANEL_SHORTCUTS,
  REGISTRATION_WAIT_MS,
} from './keyboard-card-constants.ts';
import type { PanelShortcutSetting } from './keyboard-card-constants.ts';

const TAB_RANGE = '+ 1–9';

export type KeyboardCardOptions = {
  doc: Document;
  /** Null when no Orchestrator is configured. */
  orchestrator: () => Pick<OrchestratorClient, 'helperStatus' | 'saveHelperSettings'> | null;
  /** The panel's shortcuts as saved in the plugin's settings. */
  prefs: PrefStore;
  saveKey: (setting: PanelShortcutSetting, text: string) => void;
};

type ListedField = { label: string; field: ShortcutField; readable: (shortcut: string) => string };

/** Every shortcut of the plugin: the app's, which work in every program, and the panel's own. */
export class KeyboardCard extends Component {
  readonly #options: KeyboardCardOptions;
  readonly #isMac: boolean;
  readonly #global: HTMLElement;
  readonly #fields: ListedField[] = [];

  constructor(options: KeyboardCardOptions) {
    const { doc } = options;
    super(createElement(doc, 'section', { className: CLASS.card }));
    this.#options = options;
    this.#isMac = isMacOS(doc);
    this.#global = createElement(doc, 'div', { className: CLASS.group });
    this.#showGlobal([createStatusLine(doc, TEXT.checking)]);
    setChildren(this.root, [
      this.#global,
      createElement(doc, 'div', {
        className: CLASS.group,
        children: [this.#createTitle(TEXT.panelTitle), ...this.#createPanelFields(), this.#numberedChatTabs()],
      }),
    ]);
    void this.#loadGlobal();
  }

  #numberedChatTabs(): HTMLElement {
    const { doc, prefs } = this.#options;
    const checkbox = createElement(doc, 'input', { className: CLASS.checkbox, attributes: { type: 'checkbox' } });
    const { numberedChatTabs, chatTabModifier } = prefs.get();
    checkbox.checked = numberedChatTabs === true;
    const select = createElement(doc, 'select', {
      attributes: { 'aria-label': TEXT.modifier },
      children: TAB_MODIFIERS.map((value) => {
        const label = this.#isMac ? value.replace('Meta', 'Cmd').replace('Alt', 'Option') : value;
        return createElement(doc, 'option', { attributes: { value }, text: label.split('+').join(' + ') });
      }),
    });
    select.value = chatTabModifier ?? DEFAULT_TAB_MODIFIER;
    select.disabled = !checkbox.checked;
    checkbox.addEventListener(
      'change',
      () => {
        select.disabled = !checkbox.checked;
        prefs.set({ numberedChatTabs: checkbox.checked });
      },
      { signal: this.signal },
    );
    select.addEventListener('change', () => prefs.set({ chatTabModifier: select.value }), { signal: this.signal });
    return createElement(doc, 'div', {
      className: CLASS.combination,
      children: [
        createElement(doc, 'label', {
          className: CLASS.combination,
          children: [checkbox],
          text: TEXT.numberedChatTabs,
        }),
        select,
        createElement(doc, 'span', { text: TAB_RANGE }),
      ],
    });
  }

  #createTitle(text: string): HTMLElement {
    return createElement(this.#options.doc, 'div', { className: CLASS.title, text });
  }

  #showGlobal(children: HTMLElement[]): void {
    setChildren(this.#global, [this.#createTitle(TEXT.globalTitle), ...children]);
  }

  /** Lists the field, and refuses the keys that another listed field has. */
  #createField(options: Omit<ShortcutFieldOptions, 'signal' | 'problem'>): ShortcutField {
    const { label, readable } = options;
    const field = new ShortcutField(this.#options.doc, {
      ...options,
      signal: this.signal,
      problem: (shortcut) => {
        const other = shortcut === '' ? undefined : this.#fieldWith(readable(shortcut), label);
        return other === undefined ? null : TEXT.taken(other.label);
      },
    });
    this.#fields.push({ label, field, readable });
    return field;
  }

  #fieldWith(keys: string, ownLabel: string): ListedField | undefined {
    return this.#fields.find(
      ({ label, field, readable }) => label !== ownLabel && field.saved !== '' && readable(field.saved) === keys,
    );
  }

  #createPanelFields(): HTMLElement[] {
    const saved = cleanKeys(this.#options.prefs.get().keys);
    return PANEL_SHORTCUTS.map(
      ({ action, setting, label }) =>
        this.#createField({
          label,
          saved: saved[action],
          fallback: DEFAULT_KEYS[action],
          read: (event) => {
            const shortcut = keyName(event);
            return shortcut === null ? { problem: TEXT.notAKey } : { shortcut };
          },
          readable: (shortcut) => readableKeyName(shortcut, this.#isMac),
          save: async (shortcut) => {
            this.#options.saveKey(setting, settingForKeyName(action, shortcut));
            return Promise.resolve(null);
          },
        }).root,
    );
  }

  async #loadGlobal(): Promise<void> {
    const { doc, orchestrator } = this.#options;
    const overview = await orchestrator()
      ?.helperStatus()
      .catch(() => undefined);
    if (this.signal.aborted) return;

    if (!overview?.installed) {
      this.#showGlobal([createStatusLine(doc, overview ? TEXT.needsApp : TEXT.noOrchestrator)]);
      return;
    }

    const [windowField, ...otherFields] = this.#createGlobalFields(overview);
    const combination = createCombinationSwitch(doc, {
      isOn: overview.settings.shortcutCombination,
      save: async (isOn) => (await this.#saveGlobal({ shortcutCombination: isOn })).settings.shortcutCombination,
      signal: this.signal,
    });
    this.#showGlobal([...(windowField ? [windowField] : []), combination, ...otherFields]);
  }

  #createGlobalFields(overview: HelperOverview): HTMLElement[] {
    return GLOBAL_SHORTCUTS.map(({ setting, problem, label }) => {
      const field = this.#createField({
        label,
        saved: overview.settings[setting],
        fallback: DEFAULT_HELPER_SETTINGS[setting],
        read: (event) => readGlobalShortcut(event, this.#isMac),
        readable: (shortcut) => readableGlobalShortcut(shortcut, this.#isMac),
        save: async (shortcut) => {
          const report = (await this.#saveGlobal({ [setting]: shortcut })).run.report;
          const why = shortcut === '' ? undefined : report?.[problem];
          return why === undefined ? null : TEXT.refused(why);
        },
      });
      const why = overview.run.report?.[problem];
      if (why !== undefined) field.say(why, 'bad');

      return field.root;
    });
  }

  async #saveGlobal(change: Partial<HelperSettings>): Promise<HelperOverview> {
    const client = this.#options.orchestrator();
    if (!client) throw new Error(TEXT.noOrchestrator);

    // The app's own menu and the other field may have changed the rest while this page is open.
    const { settings } = await client.helperStatus();
    await client.saveHelperSettings({ ...settings, ...change });
    await wait(REGISTRATION_WAIT_MS);
    return client.helperStatus();
  }
}

/** Mounts the card under the "Keyboard shortcuts" heading; `remount` after the app was installed or removed. */
export function watchKeyboardSettings(options: KeyboardCardOptions): SettingsSection {
  return watchSettingsSection({
    doc: options.doc,
    headingKey: KEYBOARD_HEADING_KEY,
    identity: alwaysShown,
    create: () => new KeyboardCard(options),
  });
}
