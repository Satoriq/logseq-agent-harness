import { supportsChatCommands } from '../../../../core/src/contracts/chat-commands.ts';
import type { ContinueMode, OtherModel } from '../../../../core/src/contracts/chat-records.ts';
import { omitUndefined } from '../../../../core/src/shared/objects.ts';
import type { ProviderInfo } from '../../contracts/plugin-contracts.ts';
import { createElement, setChildren } from '../../shared/dom/element.ts';
import { menuModels, type MenuRow } from '../../shared/popup-menu/index.ts';
import { menuFold } from '../../shared/popup-menu/menu-fold.ts';
import {
  menuActionRow,
  menuCheckRow,
  updateCheckRow,
  type SectionPlace,
} from '../../shared/popup-menu/menu-section.ts';
import { POPUP_MENU_CLASS } from '../../shared/popup-menu/popup-menu-constants.ts';
import { PROMPT_TEXT } from '../mode-prompt-constants.ts';
import { createBackupFields, type Backup } from './continue-backup.ts';
import { createCheckerFields } from './continue-checker.ts';
import { firstChoice, type Destination } from './continue-pickers.ts';
import { CONTINUE_TEXT as TEXT } from './model-controls-constants.ts';

type ContinueMenu = {
  doc: Document;
  /** The provider that answers this chat. */
  primary: string;
  providers: readonly ProviderInfo[];
  edit: (() => void) | undefined;
};
type FieldsOptions = Pick<ContinueMenu, 'edit'> & { destination: Destination; refresh: () => void };

/** The other one of the two providers that Continue can use. */
function destinationFor({ primary, providers }: ContinueMenu): Destination {
  const id = primary === 'claude' ? 'codex' : 'claude';
  const provider = providers.find((candidate) => candidate.id === id);
  return { provider: id, models: provider ? menuModels(provider) : [], label: id === 'codex' ? 'Codex' : 'Claude' };
}

function firstBackup(destination: Destination): Backup {
  return { ...firstChoice(destination), shareContext: false };
}

/** A choice made for the other provider means nothing once the chat itself moved to that one. */
function unlessPrimary<Choice extends OtherModel>(choice: Choice | undefined, primary: string): Choice | undefined {
  return choice?.provider === primary ? undefined : choice;
}

/** Consent belongs to this open chat and the selected destination. */
export class ContinueSettings {
  #isEnabled = false;
  #isExpanded = false;
  #checker: OtherModel | undefined;
  #second: Backup | undefined;

  choice(primary: string): ContinueMode | undefined {
    if (!this.#isEnabled || !supportsChatCommands(primary)) return undefined;

    return omitUndefined({
      checker: unlessPrimary(this.#checker, primary),
      second: unlessPrimary(this.#second, primary),
    });
  }

  rows(options: ContinueMenu): MenuRow[] {
    const { doc, primary, edit } = options;
    if (!supportsChatCommands(primary)) return [];

    const destination = destinationFor(options);
    return [
      {
        kind: 'section',
        create: (menu) =>
          menuFold({
            ...{ doc, menu, name: 'cycle', label: TEXT.label, title: TEXT.title },
            note: () => (this.#isEnabled ? TEXT.on : ''),
            isOpen: this.#isExpanded,
            onToggle: (isOpen) => {
              this.#isExpanded = isOpen;
            },
            create: (refresh) => this.#fields({ doc, menu }, { destination, refresh, edit }),
          }),
      },
    ];
  }

  #fields(place: SectionPlace, { destination, refresh, edit }: FieldsOptions): HTMLElement {
    const { doc, menu } = place;
    const backup = createElement(doc, 'div');

    const render = (): void => {
      setChildren(backup, this.#backupParts(place, destination));
      refresh();
      menu.layout();
    };

    const checker = createCheckerFields({
      ...{ place, destination, choice: this.#checker?.provider === destination.provider ? this.#checker : undefined },
      onChange: (choice) => {
        this.#checker = choice;
      },
    });
    const second = createElement(doc, 'div', { children: [this.#secondRow(place, destination, render), backup] });
    const root = createElement(doc, 'div', {
      className: POPUP_MENU_CLASS.list,
      children: [this.#enableRow(place, render), checker, second, edit && this.#promptRow(place, edit)],
    });
    render();
    return root;
  }

  #enableRow(place: SectionPlace, render: () => void): HTMLElement {
    const row = menuCheckRow(place, {
      name: TEXT.enable,
      title: TEXT.enableDetail,
      detail: TEXT.enableDetail,
      isChecked: this.#isEnabled,
      onClick: () => {
        this.#isEnabled = !this.#isEnabled;
        updateCheckRow(row, { isChecked: this.#isEnabled, title: TEXT.enableDetail });
        render();
      },
    });
    return row;
  }

  #secondRow(place: SectionPlace, destination: Destination, render: () => void): HTMLElement {
    const { provider, models, label } = destination;
    const detail = models.length ? TEXT.secondDetail(label) : TEXT.secondUnavailable(label);
    const isChosen = (): boolean => this.#second?.provider === provider;

    const row = menuCheckRow(place, {
      name: TEXT.second,
      title: detail,
      detail,
      isDisabled: !models.length && !isChosen(),
      isChecked: isChosen(),
      onClick: () => {
        this.#second = isChosen() || !models.length ? undefined : firstBackup(destination);
        updateCheckRow(row, { isChecked: isChosen(), title: detail });
        render();
      },
    });
    return row;
  }

  #backupParts(place: SectionPlace, destination: Destination): HTMLElement[] {
    const chosen = this.#second?.provider === destination.provider ? this.#second : undefined;
    return createBackupFields({
      place,
      destination,
      choice: chosen ?? firstBackup(destination),
      isDisabled: chosen === undefined,
      onChange: (choice) => {
        this.#second = choice;
      },
    });
  }

  #promptRow(place: SectionPlace, edit: () => void): HTMLElement {
    return menuActionRow(place, {
      name: 'pencil',
      label: PROMPT_TEXT.edit,
      title: PROMPT_TEXT.continueTitle,
      onClick: () => {
        place.menu.close();
        edit();
      },
    });
  }
}
