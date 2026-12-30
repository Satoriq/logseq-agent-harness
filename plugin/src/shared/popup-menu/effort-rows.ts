import type { Effort, ModelInfo } from '../../contracts/plugin-contracts';
import { POPUP_MENU_TEXT, ULTRACODE_HELP_URL } from './popup-menu-constants.ts';
import type { MenuRow } from './types';

export const EFFORT_LABEL: Record<Effort, string> = {
  auto: 'Auto',
  off: 'Off',
  minimal: 'Minimal',
  low: 'Low',
  medium: 'Medium',
  high: 'High',
  xhigh: 'Extra high',
  max: 'Max',
  ultra: 'Ultra',
  ultracode: 'Ultracode',
};

const ULTRACODE_ROW = {
  detail: POPUP_MENU_TEXT.ultracodeDetail,
  title: POPUP_MENU_TEXT.ultracodeTitle,
  help: { url: ULTRACODE_HELP_URL, title: POPUP_MENU_TEXT.ultracodeHelp },
};

export function effortRows(model: ModelInfo | undefined, current: Effort, choose: (effort: Effort) => void): MenuRow[] {
  return [
    { kind: 'group', label: POPUP_MENU_TEXT.effort },
    ...(model?.efforts ?? ['auto' as const]).map((effort): MenuRow => ({
      kind: 'item',
      label: EFFORT_LABEL[effort],
      ...(effort === 'ultracode' ? ULTRACODE_ROW : {}),
      value: effort,
      on: effort === current,
      pick: () => choose(effort),
    })),
  ];
}
