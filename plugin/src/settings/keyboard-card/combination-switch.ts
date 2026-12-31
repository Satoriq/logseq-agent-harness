import { errorMessage } from '../../../../core/src/shared/errors.ts';
import { createElement } from '../../shared/dom/element.ts';
import { listen } from '../../shared/dom/events.ts';
import { createStatusLine } from '../../shared/dom/status-line.ts';
import { KEYBOARD_CARD_CLASS as CLASS, KEYBOARD_CARD_TEXT as TEXT } from './keyboard-card-constants.ts';

export type CombinationSwitchOptions = {
  isOn: boolean;
  /** Resolves with what the Orchestrator saved. */
  save: (isOn: boolean) => Promise<boolean>;
  signal: AbortSignal;
};

/** Null when saved, or why it was not. */
async function saveProblem(isOn: boolean, save: CombinationSwitchOptions['save']): Promise<string | null> {
  try {
    // An Orchestrator from before this setting drops it without an error.
    return (await save(isOn)) === isOn ? null : TEXT.combinationFailed(TEXT.outdatedOrchestrator);
  } catch (error) {
    return TEXT.combinationFailed(errorMessage(error, ''));
  }
}

/** Makes the shortcut that shows the app go through a whole voice message. */
export function createCombinationSwitch(doc: Document, { isOn, save, signal }: CombinationSwitchOptions): HTMLElement {
  const checkbox = createElement(doc, 'input', { className: CLASS.checkbox, attributes: { type: 'checkbox' } });
  checkbox.checked = isOn;
  const status = createElement(doc, 'div');

  const handleChange = async (): Promise<void> => {
    checkbox.disabled = true;
    const problem = await saveProblem(checkbox.checked, save);
    checkbox.disabled = false;
    if (problem !== null) checkbox.checked = !checkbox.checked;

    status.replaceChildren(...(problem === null ? [] : [createStatusLine(doc, problem, 'bad')]));
  };

  listen({ target: checkbox, type: 'change', listener: () => void handleChange(), signal });
  return createElement(doc, 'div', {
    children: [
      createElement(doc, 'label', { className: CLASS.combination, children: [checkbox], text: TEXT.combination }),
      createStatusLine(doc, TEXT.combinationHint),
      status,
    ],
  });
}
