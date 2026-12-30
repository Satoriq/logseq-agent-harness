import type { SettingSchemaDesc } from '@logseq/libs/dist/LSPlugin';
import { MIN_RELATIVE_SCORE } from '../../engine/native-rag/lexical-cutoff.ts';
import { displayText } from '../../../../core/src/shared/text-format.ts';
import { GEMMA_NOTES_PROFILE } from '../../engine/native-rag/embedding-profiles.ts';
import type { MinScores } from '../../engine/native-rag/embedding-profiles.ts';
import { formatScore, SCORE_LIMIT_KEY, SCORE_LIMIT_RANGE, SCORE_LIMIT_TEXT } from './score-limit-settings-constants.ts';
import type { ScoreLimitKey } from './score-limit-settings-constants.ts';
import { textSetting } from './settings-sections.ts';

/** What the user typed, by setting. Logseq saves a text field as text. */
export type ScoreLimitSettings = Partial<Record<ScoreLimitKey, string>>;

const DECIMAL_COMMA = ',';
const RECOMMENDED = GEMMA_NOTES_PROFILE.minScore;

/** Null for a blank or unusable limit. */
function scoreLimit(typed: unknown): number | null {
  const text = displayText(typed).trim().replace(DECIMAL_COMMA, '.');
  const limit = Number(text);
  return text !== '' && limit >= SCORE_LIMIT_RANGE.min && limit <= SCORE_LIMIT_RANGE.max ? limit : null;
}

export function bm25CutoffForSettings(settings: ScoreLimitSettings): number {
  return scoreLimit(settings[SCORE_LIMIT_KEY.bm25]) ?? MIN_RELATIVE_SCORE;
}

/** The scores a note needs: the user's own limits, or the recommended ones. */
export function minScoresForSettings(settings: ScoreLimitSettings): MinScores {
  return {
    automatic: scoreLimit(settings[SCORE_LIMIT_KEY.automatic]) ?? RECOMMENDED.automatic,
    requested: scoreLimit(settings[SCORE_LIMIT_KEY.requested]) ?? RECOMMENDED.requested,
  };
}

/** The recommended limit for each field left blank, so the page shows the number that counts. */
export function filledScoreLimits(settings: ScoreLimitSettings): ScoreLimitSettings {
  const isBlank = (key: ScoreLimitKey): boolean => displayText(settings[key]).trim() === '';
  const { automatic, requested, bm25 } = SCORE_LIMIT_KEY;
  return {
    ...(isBlank(bm25) ? { [bm25]: formatScore(MIN_RELATIVE_SCORE) } : {}),
    ...(isBlank(automatic) ? { [automatic]: formatScore(RECOMMENDED.automatic) } : {}),
    ...(isBlank(requested) ? { [requested]: formatScore(RECOMMENDED.requested) } : {}),
  };
}

/** Tells the user about a limit that can't be used; null when every changed one can. */
export function scoreLimitProblem(changed: ScoreLimitSettings): string | null {
  const typed = Object.values(SCORE_LIMIT_KEY)
    .map((key) => displayText(changed[key]).trim())
    .find((text) => text !== '' && scoreLimit(text) === null);
  return typed === undefined ? null : SCORE_LIMIT_TEXT.unusable(typed);
}

export function scoreLimitSettings(): SettingSchemaDesc[] {
  const { automatic, requested, bm25 } = SCORE_LIMIT_KEY;
  return [
    textSetting(automatic, SCORE_LIMIT_TEXT.automatic(RECOMMENDED.automatic), formatScore(RECOMMENDED.automatic)),
    textSetting(bm25, SCORE_LIMIT_TEXT.bm25(MIN_RELATIVE_SCORE), formatScore(MIN_RELATIVE_SCORE)),
    textSetting(requested, SCORE_LIMIT_TEXT.requested(RECOMMENDED.requested), formatScore(RECOMMENDED.requested)),
  ];
}
