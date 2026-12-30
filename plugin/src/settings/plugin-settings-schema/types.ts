import type { AiApprovalSettings, ChatApprovalSettings } from '../approval-preferences.ts';
import type { AppAccessSettings } from '../app-access.ts';
import type { WorkLimits } from '../../../../core/src/contracts/work-limits';
import type { ChatHistorySettings } from './chat-history-settings.ts';
import type { PastChatSettings } from './past-chat-settings.ts';
import type { PictureLimitSettings } from './picture-limit-settings.ts';
import type { ScoreLimitSettings } from './score-limit-settings.ts';
import type { ModelChoice } from '../../contracts/plugin-contracts';

export type ModelPick = ModelChoice;

export type GlobalSettings = ChatApprovalSettings &
  AiApprovalSettings &
  AppAccessSettings &
  ScoreLimitSettings &
  PastChatSettings &
  ChatHistorySettings &
  PictureLimitSettings &
  Partial<WorkLimits> & {
    aiTagEnabled?: boolean;
    /** The tag's name, with or without its #. */
    aiTagName?: string;
    collapseFloatingActivity?: boolean;
    autoFoldActivity?: boolean;
    collapseFullActivity?: boolean;
    appearanceFloatingFont?: string;
    appearanceFloatingSize?: string;
    appearanceFloatingLabelSize?: string;
    appearanceAppSize?: string;
    appearanceAppLabelSize?: string;
    appearanceFont?: string;
    appearanceSize?: string;
    appearanceLightBackground?: string;
    appearanceLightText?: string;
    appearanceDarkBackground?: string;
    appearanceDarkText?: string;
    defaultModel?: string;
    /** A DEFAULT_EFFORT_CHOICES label. */
    defaultEffort?: string;
    /** Who answers @ai. `workerModel` is its name before 0.30.124, read once to carry it over. */
    aiModel?: string;
    aiPrompt?: string;
    aiEffort?: string;
    aiCodexFast?: boolean;
    workerModel?: string;
    /** Claude and Codex may search the web for @ai answers. `workerWeb` is its earlier name. */
    aiWebSearch?: boolean;
    workerWeb?: boolean;
    /** A MEMORY_WORD_SETTINGS label. */
    memoryWords?: string;
    /** A MEMORY_SAVING_SETTINGS choice. */
    summarizeCloud?: boolean;
    summarizeLocal?: boolean;
    memoryModel?: string;
    memoryLimit?: string;
    deleteChatArchive?: string;
    memorySaving?: string;
    claudeGoalRuns?: number | string;
    claudeGoalReport?: string;
    claudeGoalFinish?: string;
    claudeGoalCriteria?: string;
    /** The voice model's name (speech-models.ts). */
    voiceInputModel?: string;
    /** A VOICE_RELEASE_SETTINGS choice. */
    voiceInputKeepFor?: string;
    /** Before 5 minutes became the default; moved to `voiceInputKeepFor` at start. */
    voiceInputRelease?: string | null;
  };

export type SettingsChanges = {
  defaultModel?: ModelPick;
};
