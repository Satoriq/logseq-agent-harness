import { acceleratorProblem, DEFAULT_HELPER_SETTINGS } from '../../../../core/src/contracts/helper-app.ts';
import type { HelperSettings } from '../../../../core/src/contracts/helper-app.ts';
import { createButton } from '../../shared/dom/buttons.ts';
import { createElement, DOM_ATTRIBUTE, setAttributes } from '../../shared/dom/element.ts';
import { listen } from '../../shared/dom/events.ts';
import { createStatusLine } from '../../shared/dom/status-line.ts';
import { isMacOS } from '../../shared/dom/system.ts';
import { ELECTRON_KEYS, HELPER_APP_CLASS as CLASS, HELPER_APP_TEXT as TEXT } from './helper-app-card-constants.ts';
import type { ViewContext } from './helper-app-view.ts';

const KEY_CODES = /^(?:Key|Digit)([A-Z0-9])$/u;
const MODIFIER = /^(?:Meta|Control|Alt|Shift)(?:Left|Right)$/u;

export function recordedShortcut(event: KeyboardEvent, mac: boolean): string {
  const key = KEY_CODES.exec(event.code)?.[1] ?? ELECTRON_KEYS.get(event.code) ?? event.code;
  const meta = mac ? 'Command' : 'Super';
  return [event.metaKey && meta, event.ctrlKey && 'Control', event.altKey && 'Alt', event.shiftKey && 'Shift', key]
    .filter(Boolean)
    .join('+');
}

/** Tab alone still moves the focus, so the keyboard can leave the recording button. */
function leavesField(event: KeyboardEvent): boolean {
  return event.key === 'Tab' && !event.ctrlKey && !event.metaKey && !event.altKey;
}

/** Records the helper app's global shortcut and offers to save, clear or reset it. */
class ShortcutField {
  readonly root: HTMLElement;
  readonly #settings: HelperSettings;
  readonly #isMac: boolean;
  readonly #display: HTMLElement;
  readonly #hint: HTMLElement;
  readonly #save: HTMLButtonElement;
  readonly #record: HTMLButtonElement;
  #shortcut: string;
  #isRecording = false;

  constructor({ doc, actions, signal }: ViewContext, settings: HelperSettings) {
    this.#settings = settings;
    this.#shortcut = settings.shortcut;
    this.#isMac = isMacOS(doc);
    this.#display = createElement(doc, 'kbd', { className: CLASS.input });
    this.#hint = createStatusLine(doc, TEXT.shortcutHint);
    setAttributes(this.#hint, { [DOM_ATTRIBUTE.ariaLive]: 'polite' });
    const button = (label: string, onClick: () => void) =>
      createButton(doc, { className: CLASS.button, label, onClick, signal });
    this.#save = button(TEXT.shortcutSave, () => actions.save({ ...settings, shortcut: this.#shortcut }));
    this.#record = button(TEXT.record, () => this.#show(this.#shortcut, !this.#isRecording));
    listen({ target: this.#record, type: 'keydown', listener: (event) => this.#onKey(event as KeyboardEvent), signal });
    listen({ target: this.#record, type: 'blur', listener: () => this.#stopRecording(), signal });
    this.root = createElement(doc, 'div', {
      className: CLASS.field,
      text: TEXT.shortcut,
      children: [
        this.#display,
        this.#record,
        button(TEXT.clear, () => this.#show('')),
        button(TEXT.reset, () => this.#show(DEFAULT_HELPER_SETTINGS.shortcut)),
        this.#save,
        this.#hint,
      ],
    });
    this.#show(settings.shortcut);
  }

  #show(shortcut: string, isRecording = false): void {
    this.#isRecording = isRecording;
    this.#shortcut = shortcut;
    this.#record.textContent = isRecording ? TEXT.cancel : TEXT.record;
    this.#display.textContent = isRecording ? TEXT.recording : this.#readable(shortcut);
    this.#hint.textContent = TEXT.shortcutHint;
    this.#save.disabled = isRecording || shortcut === this.#settings.shortcut;
    if (isRecording) this.#record.focus();
  }

  #readable(shortcut: string): string {
    if (shortcut === '') return TEXT.disabled;

    return shortcut
      .replace('CommandOrControl', this.#isMac ? 'Command' : 'Control')
      .split('+')
      .join(' + ');
  }

  #stopRecording(): void {
    if (this.#isRecording) this.#show(this.#shortcut);
  }

  #onKey(event: KeyboardEvent): void {
    if (!this.#isRecording || leavesField(event)) return;

    event.preventDefault();
    event.stopPropagation();
    if (event.repeat || MODIFIER.test(event.code)) return;
    if (event.key === 'Escape') return this.#stopRecording();

    const shortcut = recordedShortcut(event, this.#isMac);
    const problem = acceleratorProblem(shortcut, this.#isMac ? 'darwin' : 'other');
    if (problem) this.#hint.textContent = problem;
    else this.#show(shortcut);
  }
}

export function shortcutField(context: ViewContext, settings: HelperSettings): HTMLElement {
  return new ShortcutField(context, settings).root;
}
