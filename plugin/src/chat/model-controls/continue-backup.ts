import type { ContinueMode } from '../../../../core/src/contracts/chat-records.ts';
import { menuCheckRow, updateCheckRow, type SectionPlace } from '../../shared/popup-menu/menu-section.ts';
import { createModelPickers, type Destination } from './continue-pickers.ts';
import { CONTINUE_TEXT as TEXT } from './model-controls-constants.ts';

export type Backup = NonNullable<ContinueMode['second']>;

type BackupOptions = {
  place: SectionPlace;
  destination: Destination;
  choice: Backup;
  isDisabled: boolean;
  onChange: (choice: Backup) => void;
};

/** The model and effort of the second provider, and whether the chat may go to it. */
export function createBackupFields(options: BackupOptions): HTMLElement[] {
  const { place, destination, isDisabled, onChange } = options;
  let { choice } = options;

  const change = (changed: Partial<Backup>): void => {
    choice = { ...choice, ...changed };
    onChange(choice);
  };

  const pickers = createModelPickers({
    ...{ place, destination, choice, isDisabled, onChange: change },
    names: { model: TEXT.model(destination.label), effort: TEXT.effortName },
  });
  const title = TEXT.shareDetail(destination.label);
  const share = menuCheckRow(place, {
    ...{ name: TEXT.share, detail: title, title, isDisabled, isChecked: choice.shareContext },
    onClick: () => {
      change({ shareContext: !choice.shareContext });
      updateCheckRow(share, { isChecked: choice.shareContext, title });
    },
  });
  return [pickers, share];
}
