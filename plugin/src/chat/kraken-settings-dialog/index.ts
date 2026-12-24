import { KRAKEN_LEVEL_CHOICES } from '../../../../core/src/contracts/work-limits.ts';
import { limitTitle } from '../../settings/plugin-settings-schema/work-limits.ts';
import { createButton } from '../../shared/dom/buttons.ts';
import { setChildren } from '../../shared/dom/element.ts';
import { keepFocus } from '../../shared/dom/keep-focus.ts';
import { createStatusLine } from '../../shared/dom/status-line.ts';
import { ModalDialog } from '../../shared/modal-dialog/index.ts';
import { closeMenu } from '../../shared/popup-menu/index.ts';
import type { MenuRow } from '../../shared/popup-menu/index.ts';
import { CHAT_OPTIONS_CLASS } from '../chat-options-dialog-constants.ts';
import { settingsChoice, settingsToggle, stackedField } from '../settings-field.ts';
import { KRAKEN_SETTINGS_HINT, KRAKEN_SETTINGS_KEY, KRAKEN_SETTINGS_TEXT } from './kraken-settings-dialog-constants.ts';
import { createTokenInput, readReportTokens } from './token-input.ts';
import type { KrakenSettings, KrakenSettingsPort } from './types.ts';

export type KrakenSettingsDialogOptions = { doc: Document; host: HTMLElement; port: KrakenSettingsPort };

/** How far Kraken goes. It edits a copy, so closing the window changes nothing. */
class KrakenSettingsDialog {
  readonly #options: KrakenSettingsDialogOptions;
  readonly #modal: ModalDialog;
  readonly #draft: KrakenSettings;
  /** One box for the whole time, so a choice beside it doesn't undo what was typed. */
  readonly #reportTokens: HTMLInputElement;

  constructor(options: KrakenSettingsDialogOptions) {
    const { doc, host, port } = options;
    const { title, close } = KRAKEN_SETTINGS_TEXT;
    this.#options = options;
    this.#draft = { ...port.read() };
    this.#modal = new ModalDialog({
      ...{ document: doc, host, label: title, title, closeTitle: close },
      instanceKey: KRAKEN_SETTINGS_KEY,
      onClose: closeMenu,
    });
    this.#reportTokens = createTokenInput(doc, {
      label: limitTitle('krakenReportTokens'),
      tokens: this.#draft.krakenReportTokens,
      signal: this.#modal.lifecycleSignal,
    });
  }

  open(): void {
    this.#modal.actions.append(this.#saveButton());
    this.#render();
    this.#modal.open();
  }

  #render(problem?: string): void {
    const { doc } = this.#options;
    const report = { label: limitTitle('krakenReportTokens'), hint: KRAKEN_SETTINGS_HINT.krakenReportTokens };
    keepFocus(this.#modal.body, () =>
      setChildren(this.#modal.body, [
        createStatusLine(doc, KRAKEN_SETTINGS_TEXT.scope),
        this.#webField(),
        this.#levelField('krakenLevelsUp'),
        this.#levelField('krakenLevelsDown'),
        stackedField(doc, { ...report, control: this.#reportTokens }),
        problem !== undefined && createStatusLine(doc, problem, 'bad'),
      ]),
    );
  }

  #webField(): HTMLElement {
    return settingsToggle(this.#options.doc, {
      ...{
        label: limitTitle('krakenWeb'),
        hint: KRAKEN_SETTINGS_HINT.krakenWeb,
        isOn: this.#draft.krakenWeb,
        signal: this.#modal.lifecycleSignal,
      },
      onToggle: () => {
        this.#draft.krakenWeb = !this.#draft.krakenWeb;
        this.#render();
      },
    });
  }

  #levelField(key: 'krakenLevelsUp' | 'krakenLevelsDown'): HTMLElement {
    const shown = this.#draft[key];
    return settingsChoice(this.#options.doc, {
      ...{ label: limitTitle(key), hint: KRAKEN_SETTINGS_HINT[key], shown, value: shown },
      rows: () =>
        KRAKEN_LEVEL_CHOICES.map((choice): MenuRow => ({
          ...{ kind: 'item', label: choice, value: choice, on: choice === shown },
          pick: () => {
            this.#draft[key] = choice;
            this.#render();
          },
        })),
    });
  }

  #saveButton(): HTMLButtonElement {
    return createButton(this.#options.doc, {
      className: CHAT_OPTIONS_CLASS.primaryAction,
      label: KRAKEN_SETTINGS_TEXT.save,
      title: KRAKEN_SETTINGS_TEXT.saveTitle,
      signal: this.#modal.lifecycleSignal,
      onClick: () => this.#save(),
    });
  }

  #save(): void {
    const krakenReportTokens = readReportTokens(this.#reportTokens.value);

    if (krakenReportTokens === null) {
      this.#render(KRAKEN_SETTINGS_TEXT.wrongTokens);
      this.#reportTokens.focus();
      return;
    }

    this.#options.port.save({ ...this.#draft, krakenReportTokens });
    this.#modal.close();
  }
}

/** Opened with a right click on the Kraken button. */
export function openKrakenSettingsDialog(options: KrakenSettingsDialogOptions): void {
  new KrakenSettingsDialog(options).open();
}
