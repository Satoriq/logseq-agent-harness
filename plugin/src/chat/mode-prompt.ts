import { LABELS, PROMPT_CLASS, PROMPT_TEXT } from './mode-prompt-constants.ts';
import { MODE_PROMPT_LIMIT, type ModePrompt } from '../../../core/src/contracts/mode-prompts.ts';
import { dialogCloseButton } from '../shared/modal-dialog/index.ts';
import { MODAL_DIALOG_CLASS } from '../shared/modal-dialog/modal-dialog-constants.ts';
import { removeAfterFade } from '../shared/modal-dialog/remove-after-fade.ts';
import { createButton } from '../shared/dom/buttons.ts';
import { createElement, setAttributes } from '../shared/dom/element.ts';
import type { ElementChildren } from '../shared/dom/element.ts';
import type { OrchestratorClient } from '../transport/orchestrator-client/index.ts';
import { settingsTextArea } from './settings-field.ts';

const PROMPT_ROWS = 14;

export type PromptPort = Pick<OrchestratorClient, 'modePrompt' | 'saveModePrompt'>;

type Editor = {
  title: string;
  read: () => Promise<string>;
  save: (text: string) => Promise<void>;
  limit?: number;
  required?: boolean;
  /** What an empty box says. */
  placeholder?: string;
  dismissOutside?: boolean;
};

/** A native modal stays centered even when opened from a narrow panel or another dialog. */
export function editPrompt(doc: Document, editor: Editor) {
  const { title, read, save, limit = MODE_PROMPT_LIMIT, required, dismissOutside } = editor;
  const dialog = createPromptDialog(doc, title);
  const box = settingsTextArea(doc, {
    label: title,
    rows: PROMPT_ROWS,
    maxLength: limit,
    placeholder: editor.placeholder ?? (required ? PROMPT_TEXT.required : PROMPT_TEXT.reset),
  });
  const error = createElement(doc, 'div', { attributes: { role: 'alert' } });

  const close = () => closeEditor(dialog);

  const dismiss = dialogCloseButton(doc, { title: PROMPT_TEXT.close, onClick: close });
  const cancel = createButton(doc, { label: PROMPT_TEXT.cancel, className: PROMPT_CLASS.cancel, onClick: close });
  if (dismissOutside) closeOnBackdrop(dialog, cancel);

  const accept = createButton(doc, {
    label: PROMPT_TEXT.save,
    className: PROMPT_CLASS.save,
    disabled: true,
    onClick: () => {
      if (required && !box.value.trim()) {
        error.textContent = PROMPT_TEXT.required;
        box.focus();
        return;
      }

      error.replaceChildren();
      dismiss.disabled = cancel.disabled = accept.disabled = box.disabled = true;
      void Promise.resolve()
        .then(() => save(box.value.trim()))
        .then(close)
        .catch((reason: unknown) => {
          dismiss.disabled = cancel.disabled = accept.disabled = box.disabled = false;
          error.textContent = reason instanceof Error ? reason.message : PROMPT_TEXT.saveError;
          box.focus();
        });
    },
  });
  fillDialog(dialog, { title, dismiss, body: [box], actions: [error, actionRow(doc, [cancel, accept])] });
  showEditor(dialog, read, { box, accept, cancel, error });
}

/** The same window with its text locked, for a prompt that is changed somewhere else. */
export function readPrompt(doc: Document, { title, hint, text }: { title: string; hint: string; text: string }) {
  const dialog = createPromptDialog(doc, title);
  const box = settingsTextArea(doc, { label: title, rows: PROMPT_ROWS, maxLength: text.length });
  box.value = text;
  setAttributes(box, { readonly: true });

  const close = () => closeEditor(dialog);
  const button = createButton(doc, { label: PROMPT_TEXT.closeReader, className: PROMPT_CLASS.cancel, onClick: close });
  closeOnBackdrop(dialog, button);
  fillDialog(dialog, {
    title,
    dismiss: dialogCloseButton(doc, { title: PROMPT_TEXT.closeReader, onClick: close }),
    body: [createElement(doc, 'div', { className: PROMPT_CLASS.hint, text: hint }), box],
    actions: [actionRow(doc, [button])],
  });
  openDialog(dialog, button);
  showFromStart(box);
}

function createPromptDialog(doc: Document, title: string): HTMLDialogElement {
  return createElement(doc, 'dialog', { className: PROMPT_CLASS.editor, attributes: { 'aria-label': title } });
}

function actionRow(doc: Document, children: ElementChildren): HTMLElement {
  return createElement(doc, 'div', { className: PROMPT_CLASS.actions, children });
}

type DialogParts = { title: string; dismiss: HTMLButtonElement; body: ElementChildren; actions: readonly Node[] };

function fillDialog(dialog: HTMLDialogElement, { title, dismiss, body, actions }: DialogParts): void {
  const doc = dialog.ownerDocument;
  dialog.append(
    createElement(doc, 'div', {
      className: MODAL_DIALOG_CLASS.header,
      children: [createElement(doc, 'strong', { text: title }), dismiss],
    }),
    createElement(doc, 'div', { className: MODAL_DIALOG_CLASS.body, children: body }),
    ...actions,
  );
}

/** Clicks on the backdrop of a native dialog target the dialog itself, as do clicks on its padding. */
function closeOnBackdrop(dialog: HTMLDialogElement, cancel: HTMLButtonElement) {
  dialog.addEventListener('click', (event) => {
    if (event.target !== dialog || cancel.disabled) return;

    const { left, right, top, bottom } = dialog.getBoundingClientRect();
    const { clientX: x, clientY: y } = event;
    if (x < left || x >= right || y < top || y >= bottom) closeEditor(dialog);
  });
}

function closeEditor(dialog: HTMLDialogElement) {
  dialog.close();
  removeAfterFade(dialog);
}

type Fields = {
  box: HTMLTextAreaElement;
  accept: HTMLButtonElement;
  cancel: HTMLButtonElement;
  error: HTMLElement;
};

/** Shows the dialog above everything else. Escape closes it unless `cancel` is locked, as while saving. */
function openDialog(dialog: HTMLDialogElement, cancel: HTMLButtonElement): void {
  dialog.addEventListener('cancel', (event) => {
    event.preventDefault();
    if (!cancel.disabled) closeEditor(dialog);
  });
  dialog.addEventListener('keydown', (event) => event.stopPropagation());
  // While Logseq's own settings are open, it cancels every wheel event that reaches the document from outside them.
  dialog.addEventListener('wheel', (event) => event.stopPropagation(), { passive: true });
  const { body } = dialog.ownerDocument;
  body.querySelector(`dialog.${PROMPT_CLASS.editor}[data-closing]`)?.remove();
  body.append(dialog);
  dialog.showModal();
}

function showFromStart(box: HTMLTextAreaElement): void {
  // Focus scrolls to the caret, which is at the end of a text that was just filled in.
  box.setSelectionRange(0, 0);
  box.focus();
}

function showEditor(dialog: HTMLDialogElement, read: Editor['read'], fields: Fields) {
  const { box, accept, cancel, error } = fields;
  box.disabled = true;
  openDialog(dialog, cancel);
  void Promise.resolve()
    .then(read)
    .then((text) => {
      if (!dialog.open) return;

      box.value = text;
      box.disabled = accept.disabled = false;
      showFromStart(box);
    })
    .catch((reason: unknown) => {
      error.textContent = reason instanceof Error ? reason.message : PROMPT_TEXT.readError;
    });
}

export function editModePrompt(doc: Document, port: PromptPort, key: ModePrompt) {
  editPrompt(doc, {
    title: `${LABELS[key]} prompt`,
    dismissOutside: key === 'goal',
    read: () => port.modePrompt(key),
    save: (text) => port.saveModePrompt(key, text),
  });
}

export function promptButton(doc: Document, port: PromptPort, key: ModePrompt) {
  return createButton(doc, {
    className: PROMPT_CLASS.edit,
    label: key === 'jobs' ? PROMPT_TEXT.jobs : PROMPT_TEXT.edit,
    title: `Edit prompt for ${LABELS[key]}`,
    onClick: () => editModePrompt(doc, port, key),
  });
}
