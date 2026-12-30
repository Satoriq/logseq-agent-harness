import type { OtherModel } from '../../../../core/src/contracts/chat-records.ts';
import { createElement, setChildren } from '../../shared/dom/element.ts';
import { menuHint, type SectionPlace } from '../../shared/popup-menu/menu-section.ts';
import { createModelPickers, createPicker, firstChoice, type Destination } from './continue-pickers.ts';
import { CONTINUE_TEXT as TEXT } from './model-controls-constants.ts';

type CheckerOptions = {
  place: SectionPlace;
  destination: Destination;
  /** Undefined while the model that answers also checks. */
  choice: OtherModel | undefined;
  onChange: (choice: OtherModel | undefined) => void;
};

/** "Who checks progress": the current model, or a model of the other provider. */
export function createCheckerFields({ place, destination, choice, onChange }: CheckerOptions): HTMLElement {
  const { doc, menu } = place;
  const { label, models } = destination;
  const details = createElement(doc, 'div');
  let chosen = choice;

  const render = (): void => {
    const pickers =
      chosen &&
      createModelPickers({
        ...{ place, destination, choice: chosen, onChange },
        names: { model: TEXT.checkModel(label), effort: TEXT.checkEffort },
      });
    setChildren(details, [pickers, menuHint(doc, checkerHint(destination, chosen !== undefined))]);
    menu.layout();
  };

  const pick = (picked: OtherModel | undefined): void => {
    chosen = picked;
    onChange(picked);
    render();
  };

  const picker = createPicker(place, {
    caption: TEXT.checker,
    name: TEXT.checker,
    current: () => (chosen ? TEXT.differentModel(label) : TEXT.currentModel),
    items: () => [
      { label: TEXT.currentModel, onPick: () => pick(undefined) },
      ...(models.length > 0
        ? [{ label: TEXT.differentModel(label), onPick: () => pick(chosen ?? firstChoice(destination)) }]
        : []),
    ],
  });
  render();
  return createElement(doc, 'div', { children: [picker, details] });
}

function checkerHint({ label, models }: Destination, isDifferent: boolean): string {
  if (isDifferent) return TEXT.differentDetail(label);

  return models.length > 0 ? '' : TEXT.checkerUnavailable(label);
}
