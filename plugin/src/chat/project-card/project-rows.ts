import type { DecisionSummary } from '../../../../core/src/projects/project-overview.ts';
import { errorMessage } from '../../../../core/src/shared/errors.ts';
import { truncate } from '../../../../core/src/shared/text-format.ts';
import { LINE_BREAK } from '../../../../core/src/shared/text-patterns.ts';
import { createButton } from '../../shared/dom/buttons.ts';
import { createElement, updateElement } from '../../shared/dom/element.ts';
import { MAX_NOTE_CHARACTERS, PROJECT_CARD_CLASS, PROJECT_CARD_TEXT } from './project-card-constants.ts';
import type { NewerNote } from './types.ts';

/** What the rows of the card and of the list of newer notes can do. */
export type RowActions = {
  doc: Document;
  signal: AbortSignal;
  openBlock: (uuid: string) => void;
  /** Puts this text into the message box. */
  ask: (text: string) => void;
};

/** A label and a line that opens its block. */
export function noteRow(
  { doc, signal, openBlock }: RowActions,
  { label, text, uuid }: { label: string; text: string; uuid: string },
  extra: HTMLElement | null = null,
): HTMLElement {
  const words = truncate(text.replace(LINE_BREAK, ' '), MAX_NOTE_CHARACTERS);
  return createElement(doc, 'div', {
    className: PROJECT_CARD_CLASS.row,
    children: [
      createElement(doc, 'span', { className: PROJECT_CARD_CLASS.label, text: label }),
      createButton(doc, {
        className: PROJECT_CARD_CLASS.text,
        label: words,
        title: PROJECT_CARD_TEXT.open,
        signal,
        onClick: () => openBlock(uuid),
      }),
      extra,
    ],
  });
}

export function decisionRow(actions: RowActions, { text, since, uuid }: DecisionSummary): HTMLElement {
  return noteRow(actions, { label: PROJECT_CARD_TEXT.decision, text: PROJECT_CARD_TEXT.dated(text, since), uuid });
}

export function newerRow(actions: RowActions, note: NewerNote, decision: DecisionSummary): HTMLElement {
  const check = createButton(actions.doc, {
    className: PROJECT_CARD_CLASS.check,
    label: PROJECT_CARD_TEXT.check,
    title: PROJECT_CARD_TEXT.checkTitle,
    signal: actions.signal,
    onClick: () => actions.ask(PROJECT_CARD_TEXT.ask(note.uuid, decision.uuid)),
  });
  const text = PROJECT_CARD_TEXT.dated(note.text, note.day);
  return noteRow(actions, { label: PROJECT_CARD_TEXT.newer, text, uuid: note.uuid }, check);
}

/** Pages that cloud models can read although their part of the project is private. */
export function warningRow(
  { doc, signal }: RowActions,
  pages: readonly string[],
  mark: () => Promise<unknown>,
): HTMLElement {
  const text = createElement(doc, 'span', {
    className: PROJECT_CARD_CLASS.warning,
    text: PROJECT_CARD_TEXT.unmarkedText(pages),
  });
  const button = createButton(doc, {
    ...{
      className: PROJECT_CARD_CLASS.check,
      label: PROJECT_CARD_TEXT.mark,
      title: PROJECT_CARD_TEXT.markTitle,
      signal,
    },
    onClick: () => {
      button.disabled = true;
      void mark()
        .then(() => {
          updateElement(text, { text: PROJECT_CARD_TEXT.marked });
          button.remove();
        })
        .catch((error: unknown) => {
          updateElement(text, { text: errorMessage(error, PROJECT_CARD_TEXT.markFailed) });
          button.disabled = false;
        });
    },
  });
  return createElement(doc, 'div', {
    className: PROJECT_CARD_CLASS.row,
    children: [
      createElement(doc, 'span', { className: PROJECT_CARD_CLASS.label, text: PROJECT_CARD_TEXT.unmarked }),
      text,
      button,
    ],
  });
}
