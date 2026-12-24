import type { AutoApprove } from '../../contracts/plugin-contracts';
import type { MenuRow } from '../../shared/popup-menu/index.ts';
import { AUTO_APPROVE_NEW_BLOCKS, MODEL_CONTROLS_TEXT, REVIEW_EVERY_CHANGE } from './model-controls-constants.ts';
import { approvalSummary } from './model-controls-view.ts';

const TEXT = MODEL_CONTROLS_TEXT;

export type PermissionRowOptions = {
  /** This chat's own choice; absent while it follows the setting. */
  own: AutoApprove | undefined;
  global: AutoApprove;
  choose: (auto: AutoApprove) => void;
  openChatSettings: () => void;
};

/** How the changes of this chat are approved, in the settings menu. */
export function permissionRows({ own, global, choose, openChatSettings }: PermissionRowOptions): MenuRow[] {
  const { value, label } = approvalSummary(own, global);
  const text = TEXT.permissionMenu;
  return [
    { kind: 'group', label: value === 'custom' ? label : text.heading },
    {
      kind: 'item',
      label: TEXT.permission.review,
      value: 'review',
      on: value === 'review',
      title: text.reviewTitle,
      pick: () => choose(REVIEW_EVERY_CHANGE),
    },
    {
      kind: 'item',
      label: value === 'additions' ? label : TEXT.permission.additions,
      value: 'additions',
      on: value === 'additions',
      title: text.additionsTitle,
      pick: () => choose(AUTO_APPROVE_NEW_BLOCKS),
    },
    { kind: 'group', label: text.moreHeading },
    {
      kind: 'item',
      label: text.settings,
      value: 'settings',
      name: 'settings',
      title: text.settingsTitle,
      pick: openChatSettings,
    },
  ];
}
