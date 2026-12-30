import { createButton } from '../shared/dom/buttons.ts';
import { createElement, DOM_ATTRIBUTE } from '../shared/dom/element.ts';
import { ModalDialog } from '../shared/modal-dialog/index.ts';
import type { ChatOptions } from '../contracts/plugin-contracts';
import { CHAT_OPTIONS_CLASS, CHAT_OPTIONS_LIMIT, CHAT_OPTIONS_TEXT } from './chat-options-dialog-constants.ts';

export type ChatInstructionsOptions = {
  doc: Document;
  host: HTMLElement;
  value: ChatOptions;
  apply: (chatOptions: ChatOptions) => void;
};

export function openChatInstructions({ doc, host, value, apply }: ChatInstructionsOptions): void {
  const title = CHAT_OPTIONS_TEXT.instructions;
  const modal = new ModalDialog({
    size: 'wide',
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
