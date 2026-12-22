import { createButton } from '../shared/dom/buttons.ts';
import { setChildren, createElement, DOM_ATTRIBUTE } from '../shared/dom/element.ts';
import { ModalDialog } from '../shared/modal-dialog/index.ts';
import { closeMenu } from '../shared/popup-menu/index';
import type { MenuRow } from '../shared/popup-menu/index';
import { CHAT_APPROVAL_RULES } from '../settings/approval-preferences-constants.ts';
import { effectiveAuto, toggleChatAuto } from '../settings/approval-preferences';
import type { AutoApprove, ChatOptions, ModelInfo } from '../contracts/plugin-contracts';
import { CHAT_OPTIONS_CLASS, CHAT_OPTIONS_LIMIT, CHAT_OPTIONS_TEXT } from './chat-options-dialog-constants.ts';
import { settingsChoice, settingsToggle } from './settings-field.ts';
import type { ChoiceOptions } from './settings-field.ts';

export type ChatConfigOptions = {
  doc: Document;
  host: HTMLElement;
  claude: boolean;
  models: ModelInfo[];
  model: string;
  value: ChatOptions;
  globalAuto: AutoApprove;
  apply: (chatOptions: ChatOptions) => void;
  makeDefault: (chatOptions: ChatOptions) => void;
};

type ToggleFieldOptions = { label: string; hint: string; enabled: boolean; onToggle: () => void };

/** The settings of one chat. It edits a copy, so closing it must not mutate the tab's nested auto object. */
class ChatOptionsDialog {
  readonly #options: ChatConfigOptions;
  readonly #document: Document;
  readonly #modal: ModalDialog;
  readonly #draft: ChatOptions;

  constructor(options: ChatConfigOptions) {
    this.#options = options;
    this.#document = options.doc;
    this.#draft = { ...options.value, ...(options.value.auto ? { auto: { ...options.value.auto } } : {}) };
    this.#modal = new ModalDialog({
      document: options.doc,
      host: options.host,
      label: CHAT_OPTIONS_TEXT.dialogLabel,
      title: CHAT_OPTIONS_TEXT.title,
      closeTitle: CHAT_OPTIONS_TEXT.close,
      onClose: closeMenu,
    });
  }

  open(): void {
    this.#modal.actions.append(...this.#actionButtons());
    this.#render();
    this.#modal.open();
  }

  #render(): void {
    setChildren(this.#modal.body, [...this.#autoRuleRows(), ...(this.#options.claude ? this.#claudeFields() : [])]);
  }

  #claudeFields(): HTMLElement[] {
    return [
      this.#backupModelField(),
      createElement(this.#document, 'div', {
        className: CHAT_OPTIONS_CLASS.hint,
        text: CHAT_OPTIONS_TEXT.toolsNotice,
      }),
    ];
  }

  #createChoiceField(choice: ChoiceOptions): HTMLElement {
    return settingsChoice(this.#document, choice);
  }

  #createToggle({ label, hint, enabled, onToggle }: ToggleFieldOptions): HTMLElement {
    return settingsToggle(this.#document, {
      label,
      hint,
      isOn: enabled,
      signal: this.#modal.lifecycleSignal,
      onToggle: () => {
        onToggle();
        this.#render();
      },
    });
  }

  /** Always show the effective rules. Editing a switch creates a chat-specific override. */
  #autoRuleRows(): HTMLElement[] {
    const effectiveRules = effectiveAuto(this.#draft.auto, this.#options.globalAuto);
    const isInherited = this.#draft.auto === undefined;
    const notice = createElement(this.#document, 'div', {
      className: CHAT_OPTIONS_CLASS.hint,
      text: isInherited ? CHAT_OPTIONS_TEXT.inheritedRules : CHAT_OPTIONS_TEXT.chatRules,
    });
    const rules = CHAT_APPROVAL_RULES.map(({ key, label, hint }) =>
      this.#createToggle({ label, hint, enabled: effectiveRules[key], onToggle: () => this.#toggleRule(key) }),
    );
    return [notice, ...rules, ...(isInherited ? [] : [this.#useDefaultsButton()])];
  }

  #toggleRule(key: keyof AutoApprove): void {
    const rules = toggleChatAuto(this.#draft.auto, this.#options.globalAuto, key);
    if (rules) this.#draft.auto = rules;
    else delete this.#draft.auto;
  }

  #useDefaultsButton(): HTMLButtonElement {
    return createButton(this.#document, {
      className: CHAT_OPTIONS_CLASS.linkButton,
      label: CHAT_OPTIONS_TEXT.useDefaults,
      title: CHAT_OPTIONS_TEXT.useDefaultsHint,
      signal: this.#modal.lifecycleSignal,
      onClick: () => {
        delete this.#draft.auto;
        this.#render();
      },
    });
  }

  #backupModelField(): HTMLElement {
    const otherModels = this.#options.models.filter((model) => model.id !== this.#options.model);
    const backupModel = otherModels.find((model) => model.id === this.#draft.fallback);
    return this.#createChoiceField({
      label: CHAT_OPTIONS_TEXT.backupModel,
      hint: CHAT_OPTIONS_TEXT.backupModelHint,
      shown: backupModel?.label ?? CHAT_OPTIONS_TEXT.noBackupModel,
      value: backupModel?.id ?? '',
      rows: () => [
        {
          kind: 'item',
          label: CHAT_OPTIONS_TEXT.noBackupModel,
          value: '',
          on: !backupModel,
          pick: () => {
            delete this.#draft.fallback;
            this.#render();
          },
        },
        ...otherModels.map((model): MenuRow => ({
          kind: 'item',
          label: model.label,
          value: model.id,
          on: model.id === this.#draft.fallback,
          pick: () => {
            this.#draft.fallback = model.id;
            this.#render();
          },
        })),
      ],
    });
  }

  #actionButtons(): HTMLButtonElement[] {
    const { claude, apply, makeDefault } = this.#options;

    const closeAfter = (save: ChatConfigOptions['apply']) => (): void => {
      save(this.#draft);
      this.#modal.close();
    };

    const makeDefaultButton = createButton(this.#document, {
      className: CHAT_OPTIONS_CLASS.secondaryAction,
      label: CHAT_OPTIONS_TEXT.makeDefault,
      title: CHAT_OPTIONS_TEXT.makeDefaultHint,
      signal: this.#modal.lifecycleSignal,
      onClick: closeAfter(makeDefault),
    });
    const applyButton = createButton(this.#document, {
      className: CHAT_OPTIONS_CLASS.primaryAction,
      label: CHAT_OPTIONS_TEXT.apply,
      title: CHAT_OPTIONS_TEXT.applyHint,
      signal: this.#modal.lifecycleSignal,
      onClick: closeAfter(apply),
    });
    return claude ? [makeDefaultButton, applyButton] : [applyButton];
  }
}

/** The settings of one chat, beyond the choices kept next to the composer. */
export function openChatConfig(options: ChatConfigOptions): void {
  new ChatOptionsDialog(options).open();
}

export function openChatInstructions({
  doc,
  host,
  value,
  apply,
}: Pick<ChatConfigOptions, 'doc' | 'host' | 'value' | 'apply'>): void {
  const title = CHAT_OPTIONS_TEXT.instructions;
  const modal = new ModalDialog({
    document: doc,
    host,
    label: title,
    title,
    closeTitle: CHAT_OPTIONS_TEXT.close,
  });
  const input = createElement(doc, 'textarea', {
    className: CHAT_OPTIONS_CLASS.instructions,
    attributes: { [DOM_ATTRIBUTE.ariaLabel]: title },
  });
  input.rows = CHAT_OPTIONS_LIMIT.instructionsRows;
  input.maxLength = CHAT_OPTIONS_LIMIT.instructionsCharacters;
  input.placeholder = CHAT_OPTIONS_TEXT.instructionsPlaceholder;
  input.value = value.instructions ?? '';
  modal.body.append(input);
  modal.actions.append(
    createButton(doc, {
      className: CHAT_OPTIONS_CLASS.primaryAction,
      label: CHAT_OPTIONS_TEXT.apply,
      title: CHAT_OPTIONS_TEXT.applyHint,
      signal: modal.lifecycleSignal,
      onClick: () => {
        const options = { ...value };
        const instructions = input.value.trim();
        if (instructions) options.instructions = instructions;
        else delete options.instructions;

        apply(options);
        modal.close();
      },
    }),
  );
  modal.open();
  input.focus();
}
