import type { ActivityDetail, Prefs } from '../../contracts/plugin-contracts';

import type { ChatApprovalSettings } from '../approval-preferences.ts';
import type { StoredSearchModes } from '../search-modes/index.ts';

export type StoredPrefs = ChatApprovalSettings &
  StoredSearchModes & {
    allowInternetImages?: boolean;
    /** What replies show, set in the gear menu of a reply's card. */
    showTurnInspector?: boolean;
    activityDetail?: ActivityDetail;
    showThinking?: boolean;
    showActions?: boolean;
    showTokenUsage?: boolean;
    autoFoldActivity?: boolean;
    collapseFullActivity?: boolean;
    collapseFloatingActivity?: boolean;
    appearanceFloatingFont?: string;
    appearanceFloatingSize?: string;
    appearanceFloatingLabelSize?: string;
    appearanceAppSize?: string;
    appearanceAppLabelSize?: string;
    appearanceFont?: string;
    appearanceSize?: number;
    appearanceLightBackground?: string;
    appearanceLightText?: string;
    appearanceDarkBackground?: string;
    appearanceDarkText?: string;
    /** The settings page's Default effort, a DEFAULT_EFFORT_CHOICES label. */
    defaultEffort?: string;
    prefDefaultProvider?: string;
    prefDefaultModel?: string;
    prefChatId?: string;
    prefIncludePage?: boolean;
    /** ContextPreferences as JSON. */
    prefContext?: string;
    /** From before chats had their own options. */
    prefWeb?: boolean;
    /** ChatOptions as JSON. */
    prefOptions?: string;
    prefLayout?: string;
    prefInboxClosed?: boolean;
    prefJobsSeenAt?: number;
    /** As written on the plugin's settings page. */
    keyMicrophone?: string;
    keyPrevTab?: string;
    numberedChatTabs?: boolean;
    chatTabModifier?: string;
    keyNextTab?: string;
    keyCloseTab?: string;
    keyNewChat?: string;
  };

export type PrefStore = {
  get: () => Prefs;
  set: (preferences: Partial<Prefs>) => void;
};
