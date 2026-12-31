import type { SettingSchemaDesc } from '@logseq/libs/dist/LSPlugin';
import { AI_TAG_NAME_PROBLEM, DEFAULT_AI_TAG, parseAiTagName } from '../../../../core/src/contracts/ai-tag.ts';
import { settingHeading, switchSetting, textSetting } from './settings-sections.ts';
import { SETTING_TEXT } from './settings-text-constants.ts';

function isBlank(typed: string | undefined): boolean {
  return (typed ?? '').trim() === '';
}

/** Null when the typed name can't be used: the Orchestrator then keeps the one it has. Blank means the default. */
export function aiTagNameForSetting(typed: string | undefined): string | null {
  return isBlank(typed) ? DEFAULT_AI_TAG : parseAiTagName(typed);
}

/** Tells the user about a name that can't be used; null when it can, or nothing was typed. */
export function aiTagNameProblem(typed: string | undefined): string | null {
  return aiTagNameForSetting(typed) === null ? AI_TAG_NAME_PROBLEM : null;
}

export function aiTagSettings(): SettingSchemaDesc[] {
  return [
    settingHeading('headingAiTag', SETTING_TEXT.aiTag),
    switchSetting('aiTagEnabled', SETTING_TEXT.aiTagEnabled, true),
    textSetting('aiTagName', SETTING_TEXT.aiTagName, DEFAULT_AI_TAG),
  ];
}
