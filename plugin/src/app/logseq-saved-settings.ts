import { krakenLevelChoice, readWorkLimits, WORK_DEFAULTS } from '../../../core/src/contracts/work-limits.ts';
import type { WorkLimits } from '../../../core/src/contracts/work-limits.ts';
import type { KrakenSettings, KrakenSettingsPort } from '../chat/kraken-settings-dialog/types.ts';
import type { PanelDeps } from '../panel/panel-shell/index.ts';
import { currentSettings } from './logseq-host.ts';

/** Settings of this plugin that a window in the panel changes too. */

type KrakenLimits = Pick<WorkLimits, 'krakenLevelsUp' | 'krakenLevelsDown' | 'krakenReportTokens' | 'krakenWeb'>;

function savedKrakenLimits(): KrakenLimits {
  const { krakenLevelsUp, krakenLevelsDown, krakenReportTokens, krakenWeb } = currentSettings();

  try {
    return readWorkLimits({ krakenLevelsUp, krakenLevelsDown, krakenReportTokens, krakenWeb });
  } catch {
    // Saving from the window replaces what can't be read.
    return WORK_DEFAULTS;
  }
}

function readKrakenSettings(): KrakenSettings {
  const { krakenLevelsUp, krakenLevelsDown, krakenReportTokens, krakenWeb } = savedKrakenLimits();
  return {
    krakenLevelsUp: krakenLevelChoice(krakenLevelsUp),
    krakenLevelsDown: krakenLevelChoice(krakenLevelsDown),
    krakenReportTokens,
    krakenWeb,
  };
}

/** Logseq reports the saved change, and SettingsSync sends it to the Bridge. */
const krakenSettings: KrakenSettingsPort = {
  read: readKrakenSettings,
  save: (settings) => logseq.updateSettings(settings),
};

const archivePreference: NonNullable<PanelDeps['archivePreference']> = {
  read: () => currentSettings().deleteChatArchive,
  save: (value) => logseq.updateSettings({ deleteChatArchive: value ? 'Yes' : 'No' }),
};

export const savedSettings = { krakenSettings, archivePreference };
