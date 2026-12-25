type PausedFeatures = {
  journalSummaries: boolean;
  pinnedAnswers: boolean;
  projectNewerNotes: boolean;
  rawGraphTools: boolean;
};

/**
 * Features that are built but switched off for now: their buttons, daily work and tools are not there. What they
 * stored stays. docs/FUTURE-IMPROVEMENTS.md says what is open before they come back.
 */
export const PAUSED_FEATURES: PausedFeatures = {
  journalSummaries: true,
  pinnedAnswers: true,
  projectNewerNotes: true,
  rawGraphTools: true,
};
