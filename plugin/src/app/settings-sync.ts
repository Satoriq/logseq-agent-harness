import { recordWarning } from '../shared/warning-log/index.ts';
import { LIMIT_KEYS, readWorkLimits } from '../../../core/src/contracts/work-limits.ts';
import { omitUndefined } from '../../../core/src/shared/objects.ts';
import type { Appearance, ModelChoice, ProviderInfo } from '../contracts/plugin-contracts.ts';
import { APPEARANCE_KEYS, appearanceFromSettings, appearanceSettings } from '../settings/appearance-settings/index.ts';
import type { AppearanceSettings } from '../settings/appearance-settings/index.ts';
import type { prefStore } from '../settings/persisted-preferences/index.ts';
import { AI_APPROVAL_RULES, CHAT_APPROVAL_RULES } from '../settings/approval-preferences-constants.ts';
import { APP_ACCESS_RULES } from '../settings/app-access-constants.ts';
import { labelFor, settingsChanges } from '../settings/plugin-settings-schema/index.ts';
import type { GlobalSettings } from '../settings/plugin-settings-schema/index.ts';
import { aiTagNameProblem } from '../settings/plugin-settings-schema/ai-tag-settings.ts';
import { CHAT_HISTORY_ORCHESTRATOR_KEYS } from '../settings/plugin-settings-schema/chat-history-settings.ts';
import { pictureLimitProblem } from '../settings/plugin-settings-schema/picture-limit-settings.ts';
import { filledScoreLimits, scoreLimitProblem } from '../settings/plugin-settings-schema/score-limit-settings.ts';
import type { Panel } from '../panel/panel-shell/index.ts';
import { currentOrchestratorClient, currentSettings } from './logseq-host.ts';
import { pluginSettingsSchema } from './plugin-shell-settings/index.ts';
import type { PluginSettings } from './plugin-shell-settings/index.ts';

/** Settings the Orchestrator keeps a copy of. */
const ORCHESTRATOR_SETTING_KEYS = [
  'aiTagEnabled',
  'aiTagName',
  ...APP_ACCESS_RULES.map(({ setting }) => setting),
  'aiModel',
  'aiEffort',
  'aiPrompt',
  'aiCodexFast',
  ...AI_APPROVAL_RULES.map(({ setting }) => setting),
  'aiWebSearch',
  'workerModel',
  'workerWeb',
  ...CHAT_HISTORY_ORCHESTRATOR_KEYS,
  'memoryWords',
  'summarizeCloud',
  'summarizeLocal',
  'memoryLimit',
  'memoryModel',
  'memorySaving',
  'claudeGoalRuns',
  'claudeGoalReport',
  'claudeGoalFinish',
  'claudeGoalCriteria',
] as const;

type SettingsSyncOptions = {
  prefs: ReturnType<typeof prefStore>;
  localProviders: () => Promise<ProviderInfo[]>;
  panel: () => Pick<Panel, 'refreshApprovals' | 'appearanceChanged' | 'defaultsChanged'> | null;
  onOrchestratorSettings: () => void;
};

function pickDefined<Key extends keyof GlobalSettings>(
  settings: GlobalSettings,
  keys: readonly Key[],
): Partial<GlobalSettings> {
  return Object.fromEntries(keys.filter((key) => settings[key] !== undefined).map((key) => [key, settings[key]]));
}

function isSameAppearance(first: AppearanceSettings, second: AppearanceSettings): boolean {
  return APPEARANCE_KEYS.every((key) => first[key] === second[key]);
}

/** Keeps Logseq's settings page, the panel and the Orchestrator on the same choices. */
export class SettingsSync {
  readonly #options: SettingsSyncOptions;
  #providers: ProviderInfo[] = [];
  #pendingLimits = Promise.resolve();
  /**
   * What the page last showed. Keep the schema defaults locally even while the orchestrator is off.
   * Otherwise Logseq's string setting value ("14") can be compared with an older numeric cache
   * (14) and echo forever.
   */
  #shown: GlobalSettings;

  constructor(options: SettingsSyncOptions) {
    this.#options = options;
    this.#shown = this.#preferences();
  }

  /** The models the page last listed. */
  get providers(): readonly ProviderInfo[] {
    return this.#providers;
  }

  /** Lists the models the plugin and the Orchestrator have, and shows what is in force. */
  async show(): Promise<void> {
    try {
      const localProviders = await this.#options.localProviders();
      const orchestrator = currentOrchestratorClient();
      if (orchestrator) this.#syncLimits(currentSettings());

      const orchestratorProviders = orchestrator ? await orchestrator.providers().catch(() => []) : [];
      this.#providers = [...localProviders, ...orchestratorProviders];
      logseq.useSettingsSchema(pluginSettingsSchema(this.#providers));
      this.#options.onOrchestratorSettings();
      this.#shown = {
        ...this.#preferences(),
        ...this.#modelChoices(),
        ...filledScoreLimits(currentSettings()),
      };
      logseq.updateSettings(this.#shown);
    } catch {
      // A DB graph or local model can be unavailable while Logseq is opening.
      // Keep the schema usable; the native panel reports readiness on use.
      logseq.useSettingsSchema(pluginSettingsSchema([]));
    }
  }

  /**
   * This observes an update Logseq has already persisted. Never write it back from here: doing so
   * creates an updateSettings feedback loop when the orchestrator is unavailable.
   */
  apply(incoming: PluginSettings): void {
    if (LIMIT_KEYS.some((key) => incoming[key] !== undefined)) this.#syncLimits({ ...currentSettings(), ...incoming });

    const { defaultModel } = settingsChanges(incoming, this.#shown, this.#providers);
    const shownKeys = Object.keys(this.#shown) as (keyof GlobalSettings)[];
    const appearance = this.#changedAppearance(incoming);
    Object.assign(this.#shown, pickDefined(incoming, shownKeys), appearance && appearanceSettings(appearance));

    this.#tellPanel(incoming, appearance);
    if (defaultModel) this.#applyDefaultModel(defaultModel);
    if (ORCHESTRATOR_SETTING_KEYS.some((key) => incoming[key] !== undefined)) this.#options.onOrchestratorSettings();

    const problem =
      scoreLimitProblem(incoming) ?? pictureLimitProblem(incoming) ?? aiTagNameProblem(incoming.aiTagName);
    if (problem) void logseq.UI.showMsg(problem, 'warning');
  }

  /** What an open panel must show differently at once. */
  #tellPanel(incoming: PluginSettings, appearance: Appearance | null): void {
    const panel = this.#options.panel();
    if (!panel) return;

    if (CHAT_APPROVAL_RULES.some(({ setting }) => incoming[setting] !== undefined)) panel.refreshApprovals();
    if (appearance) panel.appearanceChanged(appearance);
  }

  #syncLimits(settings: PluginSettings): void {
    const orchestrator = currentOrchestratorClient();
    if (!orchestrator) return;

    this.#pendingLimits = this.#pendingLimits
      .then(async () => {
        let limits;

        try {
          limits = readWorkLimits(settings);
        } catch (error) {
          recordWarning((error as Error).message, { source: 'settings' });
          void logseq.UI.showMsg((error as Error).message, 'error');
          return;
        }

        await orchestrator.saveWorkLimits(limits);
      })
      .catch(() => {
        recordWarning('Limits could not be saved to the Orchestrator.', { source: 'settings' });
        void logseq.UI.showMsg(
          'Limits could not be saved to the Orchestrator. Check the connection and reopen settings.',
          'warning',
        );
      });
  }

  #applyDefaultModel(choice: ModelChoice): void {
    this.#options.prefs.set(choice);
    this.#options.panel()?.defaultsChanged();
  }

  #preferences(): GlobalSettings {
    return appearanceSettings(this.#options.prefs.get().appearance);
  }

  /** Carries the @ai choices over to their new names once, so the page keeps showing them. */
  #modelChoices(): GlobalSettings {
    const { aiModel, aiWebSearch, workerModel, workerWeb } = currentSettings();
    return omitUndefined({
      defaultModel: labelFor(this.#providers, this.#options.prefs.get()) ?? undefined,
      aiModel: aiModel === undefined ? workerModel : undefined,
      aiWebSearch: aiWebSearch === undefined ? workerWeb : undefined,
    });
  }

  /**
   * Compares parsed values, never their transport representation. Logseq's settings schema
   * uses strings, while an older in-memory cache can still contain a numeric font size.
   */
  #changedAppearance(incoming: GlobalSettings): Appearance | null {
    const before = appearanceSettings(appearanceFromSettings(this.#shown));
    const appearance = appearanceFromSettings({ ...before, ...pickDefined(incoming, APPEARANCE_KEYS) });
    return isSameAppearance(appearanceSettings(appearance), before) ? null : appearance;
  }
}
