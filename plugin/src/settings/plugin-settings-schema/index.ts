import { workLimitSettings } from './work-limits.ts';
import type { SettingSchemaDesc } from '@logseq/libs/dist/LSPlugin';
import type { ModelInfo, PrivacyLists, ProviderInfo } from '../../contracts/plugin-contracts';
import type { GlobalSettings, ModelPick, SettingsChanges } from './types';
import { MEMORY_SAVING_SETTINGS, MEMORY_WORD_SETTINGS } from './plugin-settings-schema-constants.ts';
import {
  aiMentionSettings,
  appearanceSettings,
  approvalSettings,
  connectedAppSettings,
  claudeGoalSettings,
  keyboardSettings,
  memorySettings,
  modelSettings,
  settingHeading,
  switchSetting,
} from './settings-sections.ts';
import { SETTING_TEXT } from './settings-text-constants.ts';
import { aiTagSettings } from './ai-tag-settings.ts';
import { chatHistorySettings } from './chat-history-settings.ts';
import { pastChatSettings } from './past-chat-settings.ts';
import { pictureLimitSetting } from './picture-limit-settings.ts';
import { scoreLimitSettings } from './score-limit-settings.ts';
import { voiceSettingsSchema } from './voice-settings.ts';
import { DEFAULT_MEMORY_WORDS } from '../../../../core/src/memory/memory-page.ts';

const NATIVE_PROVIDER_ID = 'native-huggingface';
const PARENTHETICAL = /\s*\([^)]*\)/g;

export type { GlobalSettings, ModelPick, SettingsChanges } from './types';
export {
  AI_MODEL_KEY,
  AI_WEB_KEY,
  OFF,
  DEFAULT_EFFORT_CHOICES,
  DEFAULT_MEMORY_WORDS_LABEL,
  KEYBOARD_HEADING_KEY,
  MEMORY_SAVING_SETTINGS,
  MEMORY_WORD_SETTINGS,
} from './plugin-settings-schema-constants.ts';
export {
  movedVoiceRelease,
  speechModelIdForSetting,
  speechReleaseDelayForSetting,
  VOICE_RELEASE_SETTINGS,
  VOICE_SETTING_KEY,
} from './voice-settings.ts';

/**
 * What goes on Logseq's own settings page for this plugin. Its lists can only hold plain text, so a
 * model is shown as "Claude · Opus 5.5" and turned back into its ids here. No Logseq calls in this
 * file, so it can be tested on its own.
 */

export { effortForLabel as effortForSetting } from '../../../../core/src/contracts/default-model.ts';

export function memoryWordsForSetting(label: string | undefined): number {
  return MEMORY_WORD_SETTINGS.find((choice) => choice.label === label)?.words ?? DEFAULT_MEMORY_WORDS;
}

/** Only an explicit "Always ask" turns automatic saving off. */
export function memoryAutoForSetting(label: string | undefined): boolean {
  return label !== MEMORY_SAVING_SETTINGS.ask;
}

/** system-prompt-card puts the prompts to choose from under this heading. */
export const SYSTEM_PROMPT_KEY = 'headingSystemPrompt';

/** orchestrator-service-card puts the Orchestrator's one-click buttons under this heading. */
export const ORCHESTRATOR_SERVICE_KEY = 'headingOrchestrator';

/** helper-app-card puts the Logseq AI app's install, window and settings under this heading. */
export const HELPER_APP_KEY = 'headingHelperApp';

/** api-key-settings puts the key fields under this heading; a key is never a Logseq setting. */
export const API_KEYS_KEY = 'headingApiKeys';

/** mcp-server-settings puts the connected servers under this heading; a token is never a Logseq setting. */
export const MCP_SERVERS_KEY = 'headingMcpServers';

/** connected-apps-card puts the apps that use the notes, with their buttons, under this heading. */
export { CONNECTED_APPS_KEY } from './settings-sections.ts';

/** native-model-settings puts its three cards under these headings: chat models, note search, voice models. */
export const NATIVE_MODELS_HEADING_KEY = 'headingNativeQwen';
export const NOTE_SEARCH_HEADING_KEY = 'headingNoteSearch';

/** That page can't show a list of pills, so native-privacy-settings.ts puts one under this heading. */
export const PRIVACY_KEY = 'headingPrivacy';

export function addPill(list: readonly string[], text: string): string[] {
  const pill = text.trim();
  return pill === '' || list.some((existingPill) => existingPill.toLowerCase() === pill.toLowerCase())
    ? [...list]
    : [...list, pill];
}

/** With #private off the lists, notes with that tag are open to cloud models. */
export function privateIsOff(lists: PrivacyLists): boolean {
  return ![...lists.local, ...lists.none].some((privacyRule) => privacyRule.toLowerCase() === '#private');
}

/** "Claude (Pro, claude CLI)" → "Claude". */
export function shortLabel(provider: ProviderInfo): string {
  return provider.label.replace(PARENTHETICAL, '');
}

function modelLabel(provider: ProviderInfo, model: ModelInfo): string {
  return `${shortLabel(provider)} · ${model.label}`;
}

/** The echo provider is for testing the plumbing, so it stays out of these. */
function allModels(providers: ProviderInfo[]): { label: string; pick: ModelPick }[] {
  return providers
    .filter((provider) => provider.id !== 'echo')
    .flatMap((provider) =>
      provider.models.map((model) => ({
        label: modelLabel(provider, model),
        pick: { provider: provider.id, model: model.id },
      })),
    );
}

export function labelFor(providers: ProviderInfo[], pick: ModelPick | null | undefined): string | null {
  return (
    allModels(providers).find(
      (modelOption) => modelOption.pick.provider === pick?.provider && modelOption.pick.model === pick?.model,
    )?.label ?? null
  );
}

export function pickFor(providers: ProviderInfo[], label: string | undefined): ModelPick | null {
  return allModels(providers).find((modelOption) => modelOption.label === label)?.pick ?? null;
}

const LEGACY_VERSION = /^[^0-9]*[45](?!\d)/u;

// Claude CLI aliases follow the installed version. Keep their quick-reply labels stable across updates.
export function mentionModels(providers: readonly ProviderInfo[]): ProviderInfo[] {
  return providers.map((provider) => ({
    ...provider,
    models: provider.models.flatMap((model) => {
      if (provider.id === 'claude' && (model.id === 'sonnet' || model.id === 'opus')) {
        const alias = model.id === 'sonnet' ? 'Sonnet' : 'Opus';
        return [{ ...model, label: `${alias} (quick reply)` }];
      }

      return LEGACY_VERSION.test(model.label) ? [] : [model];
    }),
  }));
}

/** First on the page. */
export function systemPromptHeading(): SettingSchemaDesc {
  return settingHeading(SYSTEM_PROMPT_KEY, SETTING_TEXT.systemPrompt);
}

/** Right above the Orchestrator's URL and token. */
export function orchestratorServiceHeading(): SettingSchemaDesc {
  return settingHeading(ORCHESTRATOR_SERVICE_KEY, SETTING_TEXT.orchestratorService);
}

/** Right below the Orchestrator's URL and token: the app is built and run by the Orchestrator. */
export function helperAppHeading(): SettingSchemaDesc {
  return settingHeading(HELPER_APP_KEY, SETTING_TEXT.helperApp);
}

/** What runs on this computer, each section with its own card of downloads. */
function localModelSettings(): SettingSchemaDesc[] {
  return [
    settingHeading(NATIVE_MODELS_HEADING_KEY, SETTING_TEXT.nativeModels),
    settingHeading(NOTE_SEARCH_HEADING_KEY, SETTING_TEXT.noteSearch),
    ...scoreLimitSettings(),
    pictureLimitSetting(),
    ...pastChatSettings(),
    ...chatHistorySettings(),
    ...voiceSettingsSchema(),
  ];
}

function searchResultSettings(): SettingSchemaDesc[] {
  return [
    settingHeading('headingSearchResults', SETTING_TEXT.searchResults),
    switchSetting(
      'rrf',
      [
        'Reciprocal Rank Fusion',
        'Rank qualifying BM25F and Gemma matches together by default in new Normal and Kraken chats. Turn off for word matches first. Adjust the limits in chat search settings.',
      ],
      true,
    ),
    switchSetting('preferDifferentPages', SETTING_TEXT.preferDifferentPages, false),
    settingHeading('headingLexical', [
      'BM25 lexical search',
      'Adjust how much each part of a note matters. Zero turns off a field. Changes apply to the next search.',
    ]),
  ];
}

/** In this order: connections, models, what they may read and change, what they write, looks, search results, limits. */
export function globalSchema(providers: ProviderInfo[], panel: SettingSchemaDesc[] = []): SettingSchemaDesc[] {
  const labelsOf = (list: ProviderInfo[]): string[] => allModels(list).map((modelOption) => modelOption.label);
  const models = labelsOf(providers);
  // Match the first version number so Qwen3.5 stays available alongside GPT-6.5.
  const mentionProviders = mentionModels(providers);
  const nativeModels = labelsOf(mentionProviders.filter((provider) => provider.id === NATIVE_PROVIDER_ID));
  const mentionOrchestratorModels = labelsOf(mentionProviders.filter((provider) => provider.id !== NATIVE_PROVIDER_ID));
  const orchestratorModels = labelsOf(providers.filter((provider) => provider.id !== NATIVE_PROVIDER_ID));

  return [
    settingHeading(API_KEYS_KEY, SETTING_TEXT.apiKeys),
    settingHeading(MCP_SERVERS_KEY, SETTING_TEXT.mcpServers),
    ...(models.length > 0 ? modelSettings(models) : []),
    ...localModelSettings(),
    settingHeading(PRIVACY_KEY, SETTING_TEXT.privacy),
    settingHeading('headingInternetImages', SETTING_TEXT.internetImages),
    switchSetting('allowInternetImages', SETTING_TEXT.allowInternetImages, false),
    ...approvalSettings(),
    ...connectedAppSettings(),
    ...aiTagSettings(),
    ...aiMentionSettings(
      nativeModels,
      mentionOrchestratorModels,
      mentionProviders.some(
        (provider) => provider.id === 'codex' && provider.models.some((model) => model.supportsFast),
      ),
    ),
    ...(orchestratorModels.length > 0 ? memorySettings(orchestratorModels) : []),
    ...(providers.some(({ id }) => id === 'claude') ? claudeGoalSettings() : []),
    ...keyboardSettings(),
    ...appearanceSettings(panel),
    ...searchResultSettings(),
    ...workLimitSettings(),
  ];
}

/**
 * What you changed on that page, against what it last showed. Only the default
 * model needs acting on; the other settings are read where they are used.
 */
export function settingsChanges(
  nextSettings: GlobalSettings,
  shownSettings: GlobalSettings,
  providers: ProviderInfo[],
): SettingsChanges {
  const defaultModel =
    nextSettings.defaultModel !== shownSettings.defaultModel ? pickFor(providers, nextSettings.defaultModel) : null;
  return defaultModel ? { defaultModel } : {};
}
