import { labels } from './goal-labels-constants.ts';
import { DEFAULT_CLAUDE_GOAL, GOAL_REPORTS, GOAL_FINISH } from '../../../../core/src/contracts/chat-commands.ts';
import { OWN_MODEL } from '../../../../core/src/contracts/chat-memory.ts';
import { AI_APPROVAL_RULES, CHAT_APPROVAL_RULES } from '../approval-preferences-constants.ts';
import { APP_ACCESS_RULES } from '../app-access-constants.ts';
import type { SettingSchemaDesc } from '@logseq/libs/dist/LSPlugin';
import {
  AI_MODEL_KEY,
  AI_WEB_KEY,
  DEFAULT_EFFORT_CHOICES,
  DEFAULT_MEMORY_WORDS_LABEL,
  KEYBOARD_HEADING_KEY,
  MEMORY_SAVING_SETTINGS,
  MEMORY_WORD_SETTINGS,
  OFF,
} from './plugin-settings-schema-constants.ts';
import { SETTING_TEXT, type SettingText } from './settings-text-constants.ts';

/** The groups of Logseq's settings page for this plugin, in the order it shows them. */

/** The first choice is the default. */
export function enumSetting(key: string, [title, description]: SettingText, choices: string[]): SettingSchemaDesc {
  return {
    key,
    type: 'enum',
    enumChoices: choices,
    enumPicker: 'select',
    default: choices[0] ?? '',
    title,
    description,
  };
}

export function settingHeading(key: string, [title, description]: SettingText): SettingSchemaDesc {
  return { key, type: 'heading', default: null, title, description };
}

export function textSetting(key: string, [title, description]: SettingText, fallback = ''): SettingSchemaDesc {
  return { key, type: 'string', default: fallback, title, description };
}

export function switchSetting(key: string, [title, description]: SettingText, isOn: boolean): SettingSchemaDesc {
  return { key, type: 'boolean', default: isOn, title, description };
}

export function appearanceSettings(panel: SettingSchemaDesc[]): SettingSchemaDesc[] {
  return [
    settingHeading('headingAppearance', SETTING_TEXT.appearance),
    ...panel,
    textSetting('appearanceFont', SETTING_TEXT.appearanceFont),
    textSetting('appearanceSize', SETTING_TEXT.appearanceSize, '14'),
    textSetting('appearanceFloatingFont', SETTING_TEXT.appearanceFloatingFont),
    textSetting('appearanceFloatingSize', SETTING_TEXT.appearanceFloatingSize),
    textSetting('appearanceFloatingLabelSize', SETTING_TEXT.appearanceFloatingLabelSize),
    textSetting('appearanceAppSize', SETTING_TEXT.appearanceAppSize),
    textSetting('appearanceAppLabelSize', SETTING_TEXT.appearanceAppLabelSize),
    settingHeading('headingLightColours', SETTING_TEXT.lightColours),
    textSetting('appearanceLightBackground', SETTING_TEXT.lightBackground),
    textSetting('appearanceLightText', SETTING_TEXT.lightText),
    settingHeading('headingDarkColours', SETTING_TEXT.darkColours),
    textSetting('appearanceDarkBackground', SETTING_TEXT.darkBackground),
    textSetting('appearanceDarkText', SETTING_TEXT.darkText),
  ];
}

export function modelSettings(models: string[]): SettingSchemaDesc[] {
  return [
    settingHeading('headingModels', SETTING_TEXT.models),
    enumSetting('defaultModel', SETTING_TEXT.defaultModel, models),
    enumSetting(
      'defaultEffort',
      SETTING_TEXT.defaultEffort,
      DEFAULT_EFFORT_CHOICES.map((choice) => choice.label),
    ),
  ];
}

/** The default is a local model, or Off. Never a cloud model. */
export function aiMentionSettings(
  nativeModels: string[],
  orchestratorModels: string[],
  codexFast: boolean,
): SettingSchemaDesc[] {
  if (!nativeModels.length && !orchestratorModels.length) return [];

  const choices =
    nativeModels.length > 0 ? [...nativeModels, ...orchestratorModels, OFF] : [OFF, ...orchestratorModels];
  return [
    settingHeading('headingWorker', SETTING_TEXT.aiMention),
    enumSetting(AI_MODEL_KEY, SETTING_TEXT.aiModel, choices),
    ...(orchestratorModels.length > 0
      ? [
          enumSetting(
            'aiEffort',
            SETTING_TEXT.aiEffort,
            DEFAULT_EFFORT_CHOICES.map((choice) => choice.label),
          ),
          ...(codexFast ? [switchSetting('aiCodexFast', SETTING_TEXT.aiCodexFast, false)] : []),
          ...AI_APPROVAL_RULES.map(({ setting, label, hint }) => switchSetting(setting, [label, hint], false)),
          switchSetting(AI_WEB_KEY, SETTING_TEXT.aiWebSearch, false),
        ]
      : []),
  ];
}

export function approvalSettings(): SettingSchemaDesc[] {
  return [
    settingHeading('headingChatApprovals', SETTING_TEXT.chatApprovals),
    ...CHAT_APPROVAL_RULES.map(({ setting, label, hint }) => switchSetting(setting, [label, hint], false)),
  ];
}

export const CONNECTED_APPS_KEY = 'headingConnectedApps';

export function connectedAppSettings(): SettingSchemaDesc[] {
  return [
    settingHeading(CONNECTED_APPS_KEY, SETTING_TEXT.connectedApps),
    ...APP_ACCESS_RULES.map(({ setting, label, hint }) => switchSetting(setting, [label, hint], false)),
  ];
}

export function claudeGoalSettings(): SettingSchemaDesc[] {
  return [
    settingHeading('headingClaudeGoal', [
      'Claude Code goal mode',
      'These settings apply to new /goal requests in Claude Code. Each run uses tokens. You can stop at any time.',
    ]),
    {
      key: 'claudeGoalRuns',
      type: 'number',
      title: labels.limit,
      description:
        'One run is one Claude turn and can include several tool calls. Enter a whole number of 1 or more. The default is 20 runs, including the first turn and up to 19 automatic follow-ups. Claude stops sooner if it finishes, needs your input or cannot make progress.',
      default: DEFAULT_CLAUDE_GOAL.runs,
    },
    enumSetting(
      'claudeGoalReport',
      [
        'Progress reports',
        'Show each run, ask for one-sentence updates, or show only the final report. Approval requests still appear.',
      ],
      [...GOAL_REPORTS],
    ),
    enumSetting(
      'claudeGoalFinish',
      [
        'When to finish',
        'Choose the entire goal or the first milestone. Claude checks its own work and reports the evidence. The Orchestrator does not independently verify the result.',
      ],
      [...GOAL_FINISH],
    ),
    {
      key: 'claudeGoalCriteria',
      type: 'string',
      inputAs: 'textarea',
      title: labels.criteria,
      description:
        'List what Claude should check for every /goal, one check per line. For example, “Reopen each changed page and list any broken links.” Leave blank to use the task alone. Maximum 1,000 characters.',
      default: DEFAULT_CLAUDE_GOAL.criteria,
    },
  ];
}

export function memorySettings(models: string[] = []): SettingSchemaDesc[] {
  const choices = MEMORY_WORD_SETTINGS.map((choice) => choice.label);
  return [
    settingHeading('headingMemory', SETTING_TEXT.memory),
    {
      ...enumSetting('memorySaving', SETTING_TEXT.memorySaving, Object.values(MEMORY_SAVING_SETTINGS)),
      default: MEMORY_SAVING_SETTINGS.auto,
    },
    { ...enumSetting('memoryWords', SETTING_TEXT.memoryWords, choices), default: DEFAULT_MEMORY_WORDS_LABEL },
    enumSetting('memoryLimit', SETTING_TEXT.memoryLimit, ['2000', '1500', '1000', '500', 'Off']),
    settingHeading('headingChatMemory', SETTING_TEXT.chatMemory),
    switchSetting('summarizeCloud', SETTING_TEXT.summarizeCloud, true),
    switchSetting('summarizeLocal', SETTING_TEXT.summarizeLocal, false),
    enumSetting('deleteChatArchive', SETTING_TEXT.deleteChatArchive, ['Ask on first deletion', 'Yes', 'No']),
    enumSetting('memoryModel', SETTING_TEXT.memoryModel, [OWN_MODEL, ...models]),
  ];
}

/** The keyboard-settings card under this heading records the shortcuts, so they are no fields of Logseq's page. */
export function keyboardSettings(): SettingSchemaDesc[] {
  return [settingHeading(KEYBOARD_HEADING_KEY, SETTING_TEXT.keyboard)];
}
