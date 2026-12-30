import type { PanelDeps } from '../panel/panel-shell/index.ts';
import { currentSettings } from './logseq-host.ts';

/** Settings of this plugin that a window in the panel changes too. */

const archivePreference: NonNullable<PanelDeps['archivePreference']> = {
  read: () => currentSettings().deleteChatArchive,
  save: (value) => logseq.updateSettings({ deleteChatArchive: value ? 'Yes' : 'No' }),
};

export const savedSettings = { archivePreference };
