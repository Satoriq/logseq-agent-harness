import type { ChatApprovalSettings } from '../approval-preferences.ts';
import type { AppAccessSettings } from '../app-access.ts';
import type { WorkLimits } from '../../../../core/src/contracts/work-limits';
import type { ActivityDetail, ModelChoice } from '../../contracts/plugin-contracts';

export type ModelPick = ModelChoice;

export type GlobalSettings = ChatApprovalSettings &
  AppAccessSettings &
  Partial<WorkLimits> & {
    aiTagEnabled?: boolean;
    showTurnInspector?: boolean;
    activityDetail?: ActivityDetail;
    collapseFloatingActivity?: boolean;
    collapseFullActivity?: boolean;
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
    /** What note search looks at (note-search-settings.ts). */
    noteSearchMode?: string;
    /** How finely long notes are cut for search, in characters (note-piece-settings.ts). */
    notePieceSize?: number;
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
