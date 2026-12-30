import type { SettingSchemaDesc } from '@logseq/libs/dist/LSPlugin';
import type { PastChatParts } from '../../engine/native-rag.ts';
import { switchSetting } from './settings-sections.ts';
import type { SettingText } from './settings-text-constants.ts';

/** The key is from when it covered only the summaries: who turned those off gets no messages either. */
const QUESTIONS_KEY = 'indexChatSummaries';
const ANSWERS_KEY = 'indexChatAnswers';

/** A change of one of these is taken over by the index itself, without a new build. */
export const PAST_CHAT_KEYS = [QUESTIONS_KEY, ANSWERS_KEY] as const;

const QUESTIONS_TEXT: SettingText = [
  'Search past chats with the notes',
  'Your questions and saved chat summaries go into the same search index as your notes. They compete for the same places in the results. When one matches, the AI can open the saved chat to find the details it needs, subject to your privacy rules. Very short messages like “OK” are skipped.',
];

const ANSWERS_TEXT: SettingText = [
  'Search AI answers in past chats',
  'AI answers have a separate index so they cannot crowd out your notes. Matching answers appear after the main results. For example, if the limit is 10 and only 2 answers match, you get 2. Change the maximum under Search → Notes → Past AI answers per search.',
];

export type PastChatSettings = { [QUESTIONS_KEY]?: boolean; [ANSWERS_KEY]?: boolean };

export function pastChatPartsForSettings(settings: PastChatSettings): PastChatParts {
  return { questions: settings[QUESTIONS_KEY] !== false, answers: settings[ANSWERS_KEY] !== false };
}

export function pastChatSettings(): SettingSchemaDesc[] {
  return [switchSetting(QUESTIONS_KEY, QUESTIONS_TEXT, true), switchSetting(ANSWERS_KEY, ANSWERS_TEXT, true)];
}
