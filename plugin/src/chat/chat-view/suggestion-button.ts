import { createButton } from '../../shared/dom/buttons.ts';
import { createElement, setAttributes, DOM_ATTRIBUTE } from '../../shared/dom/element.ts';
import { EMPTY_CHAT_CLASS, EMPTY_CHAT_TEXT } from './chat-view-constants.ts';
import type { ChatSuggestion, SwitchSuggestion } from './chat-suggestions-constants.ts';

export type SuggestionOptions = { doc: Document; signal: AbortSignal; onSuggestion: (prompt: string) => void };

/** One suggestion of an empty chat. It only fills the message box. */
export function suggestionButton(
  { doc, signal, onSuggestion }: SuggestionOptions,
  { label, prompt }: ChatSuggestion,
): HTMLElement {
  return createButton(doc, {
    ...{ className: EMPTY_CHAT_CLASS.suggestion, label, title: label, signal },
    onClick: () => onSuggestion(prompt),
  });
}

/** A suggestion whose first word can be clicked to change what it does. The rest of it picks the suggestion. */
export function switchSuggestion(options: SuggestionOptions, { rest, choices }: SwitchSuggestion): HTMLElement {
  const { doc, signal, onSuggestion } = options;
  let [current, other] = choices;

  const paint = (): void => {
    verb.textContent = current.verb;
    verb.title = EMPTY_CHAT_TEXT.switchVerb(current.verb, other.verb);
    setAttributes(pick, { [DOM_ATTRIBUTE.ariaLabel]: `${current.verb} ${rest}` });
    pick.title = current.about;
  };

  const verb = createButton(doc, {
    ...{ className: EMPTY_CHAT_CLASS.verb, label: current.verb, signal },
    title: EMPTY_CHAT_TEXT.switchVerb(current.verb, other.verb),
    onClick: () => {
      [current, other] = [other, current];
      paint();
    },
  });
  const pick = createButton(doc, {
    ...{ className: EMPTY_CHAT_CLASS.suggestion, label: rest, title: current.about, signal },
    onClick: () => onSuggestion(current.prompt),
  });
  paint();
  return createElement(doc, 'div', { className: EMPTY_CHAT_CLASS.switchSuggestion, children: [verb, pick] });
}
