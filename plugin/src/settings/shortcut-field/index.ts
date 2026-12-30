import { errorMessage } from '../../../../core/src/shared/errors.ts';
import { createButton } from '../../shared/dom/buttons.ts';
import { createElement, DOM_ATTRIBUTE, updateElement } from '../../shared/dom/element.ts';
import { listen } from '../../shared/dom/events.ts';
import { statusLineClassName } from '../../shared/dom/status-line.ts';
import type { StatusTone } from '../../shared/dom/status-line.ts';
import { classNames } from '../../shared/dom/class-names.ts';
import { SETTINGS_CLASS } from '../settings-section/settings-section-constants.ts';
import { SHORTCUT_FIELD_CLASS as CLASS, SHORTCUT_FIELD_TEXT as TEXT } from './shortcut-field-constants.ts';

const MODIFIER_CODE = /^(?:Meta|Control|Alt|Shift)(?:Left|Right)$/u;

/** What one press of keys gives: a shortcut, or why it can't be one. */
export type RecordedKeys = { shortcut: string } | { problem: string };

export type ShortcutFieldOptions = {
  label: string;
  /** In the form this kind of shortcut is saved in. Empty: off. */
  saved: string;
  fallback: string;
  read: (event: KeyboardEvent) => RecordedKeys;
  readable: (shortcut: string) => string;
  /** Why this shortcut can't be saved here, such as another field having it. */
  problem: (shortcut: string) => string | null;
  /** Resolves with what else to say, for example that another program holds the keys. */
  save: (shortcut: string) => Promise<string | null>;
  signal: AbortSignal;
};

/** Tab alone still moves the focus, so the keyboard can leave the recording button. */
function leavesField(event: KeyboardEvent): boolean {
  return event.key === 'Tab' && !event.ctrlKey && !event.metaKey && !event.altKey;
}

/** One shortcut: its keys, and buttons that record, clear, reset and save it. */
export class ShortcutField {
  readonly root: HTMLElement;
  readonly #options: ShortcutFieldOptions;
  readonly #keys: HTMLElement;
  readonly #hint: HTMLElement;
  readonly #save: HTMLButtonElement;
  readonly #record: HTMLButtonElement;
  #saved: string;
  #shortcut: string;
  #isRecording = false;

  constructor(doc: Document, options: ShortcutFieldOptions) {
    const { label, saved, fallback, signal } = options;
    this.#options = options;
    this.#saved = saved;
    this.#shortcut = saved;
    this.#keys = createElement(doc, 'kbd', { className: CLASS.keys });
    this.#hint = createElement(doc, 'div', { attributes: { [DOM_ATTRIBUTE.ariaLive]: 'polite' } });
    const button = (text: string, onClick: () => void, className: string = SETTINGS_CLASS.button) =>
      createButton(doc, { className, label: text, title: TEXT.buttonTitle(text, label), onClick, signal });
    this.#record = button(TEXT.record, () => this.#show(this.#shortcut, !this.#isRecording));
    this.#save = button(TEXT.save, () => void this.#saveShortcut(), SETTINGS_CLASS.mainButton);
    listen({ target: this.#record, type: 'keydown', listener: (event) => this.#onKey(event as KeyboardEvent), signal });
    listen({ target: this.#record, type: 'blur', listener: () => this.#stopRecording(), signal });
    this.root = createElement(doc, 'div', {
      className: CLASS.field,
      attributes: { [DOM_ATTRIBUTE.role]: 'group', [DOM_ATTRIBUTE.ariaLabel]: label },
      children: [
        createElement(doc, 'span', { className: CLASS.label, text: label }),
        this.#keys,
        this.#record,
        button(TEXT.clear, () => this.#show('')),
        button(TEXT.reset, () => this.#show(fallback)),
        this.#save,
        this.#hint,
      ],
    });
    this.#show(saved);
  }

  /** What is saved now, for the check that no two fields have the same keys. */
  get saved(): string {
    return this.#saved;
  }

  say(text: string, tone: StatusTone = 'neutral'): void {
    updateElement(this.#hint, { text, className: classNames(statusLineClassName(tone), { [CLASS.hint]: true }) });
  }

  #show(shortcut: string, isRecording = false): void {
    this.#isRecording = isRecording;
    this.#shortcut = shortcut;
    const isChanged = shortcut !== this.#saved;
    const problem = isChanged ? this.#options.problem(shortcut) : null;
    updateElement(this.#record, { text: isRecording ? TEXT.cancel : TEXT.record });
    updateElement(this.#keys, { text: isRecording ? TEXT.recording : this.#readable(shortcut) });
    this.#save.disabled = isRecording || !isChanged || problem !== null;
    if (isRecording) {
      this.say(TEXT.recordingHint);
      this.#record.focus();
    } else if (problem !== null) this.say(problem, 'bad');
    else this.say(isChanged ? TEXT.unsaved : '');
  }

  #readable(shortcut: string): string {
    return shortcut === '' ? TEXT.off : this.#options.readable(shortcut);
  }

  #stopRecording(): void {
    if (this.#isRecording) this.#show(this.#shortcut);
  }

  #onKey(event: KeyboardEvent): void {
    if (!this.#isRecording || leavesField(event)) return;

    event.preventDefault();
    event.stopPropagation();
    if (event.repeat || MODIFIER_CODE.test(event.code)) return;
    if (event.key === 'Escape') return this.#stopRecording();

    const recorded = this.#options.read(event);
    if ('problem' in recorded) this.say(recorded.problem, 'bad');
    else this.#show(recorded.shortcut);
  }

  async #saveShortcut(): Promise<void> {
    const shortcut = this.#shortcut;
    this.#save.disabled = true;

    try {
      const problem = await this.#options.save(shortcut);
      this.#saved = shortcut;
      this.#show(this.#shortcut);
      this.say(problem ?? TEXT.saved, problem === null ? 'good' : 'bad');
    } catch (error) {
      this.#show(this.#shortcut);
      this.say(TEXT.failed(errorMessage(error, '')), 'bad');
    }
  }
}
