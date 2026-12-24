import type { WorkLimits } from '../../../../core/src/contracts/work-limits.ts';

/** Kraken's settings in the form in which Logseq saves them: a level is one of the choices in the list. */
export type KrakenSettings = Pick<WorkLimits, 'krakenReportTokens' | 'krakenWeb'> & {
  krakenLevelsUp: string;
  krakenLevelsDown: string;
};

/** The same settings as on Logseq's page for this plugin. */
export type KrakenSettingsPort = { read: () => KrakenSettings; save: (settings: KrakenSettings) => void };
