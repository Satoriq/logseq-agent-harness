import type { Prefs } from '../../contracts/plugin-contracts.ts';

export const ACTIVITY_SETTINGS_TEXT = {
  title: 'Activity in all chats',
} as const;

type ActivitySwitch = {
  label: string;
  detail: string;
  isOn: (preferences: Prefs) => boolean;
  change: (isOn: boolean) => Partial<Prefs>;
};

/** Everything that decides how much of its work a reply shows, in the order of the menu. */
export const ACTIVITY_SWITCHES: readonly ActivitySwitch[] = [
  {
    label: 'Thinking',
    detail: 'Thoughts and notes between the steps. Click Activity to read them later.',
    isOn: ({ showThinking }) => showThinking !== false,
    change: (showThinking) => ({ showThinking }),
  },
  {
    label: 'Actions',
    detail: 'Show tool steps. Counts and changes stay visible.',
    isOn: ({ showActions }) => showActions !== false,
    change: (showActions) => ({ showActions }),
  },
  {
    label: 'Keep all steps open',
    detail: 'When off, searches and page reads fold as the model moves on',
    isOn: ({ activityDetail }) => activityDetail === 'detailed',
    change: (isOn) => ({ activityDetail: isOn ? 'detailed' : 'summary' }),
  },
  {
    label: 'Turn inspector',
    detail: 'Model calls, tool steps and how long each one took',
    isOn: ({ showTurnInspector }) => showTurnInspector === true,
    change: (showTurnInspector) => ({ showTurnInspector }),
  },
  {
    label: 'Token counts',
    detail: 'Click the counts under a reply to see what was sent to the model',
    isOn: ({ showTokenUsage }) => showTokenUsage !== false,
    change: (showTokenUsage) => ({ showTokenUsage }),
  },
  {
    label: 'Fold when the answer finishes',
    detail: 'Hide completed activity. Questions awaiting a decision stay visible.',
    isOn: ({ autoFoldActivity }) => autoFoldActivity !== false,
    change: (autoFoldActivity) => ({ autoFoldActivity }),
  },
  {
    label: 'Fold details in docked chat',
    detail: 'Changes that wait for your answer stay visible',
    isOn: ({ collapseFullActivity }) => collapseFullActivity === true,
    change: (collapseFullActivity) => ({ collapseFullActivity }),
  },
  {
    label: 'Fold details in floating chat',
    detail: 'Also in the pop-out window and the Logseq AI app',
    isOn: ({ collapseFloatingActivity }) => collapseFloatingActivity !== false,
    change: (collapseFloatingActivity) => ({ collapseFloatingActivity }),
  },
];
