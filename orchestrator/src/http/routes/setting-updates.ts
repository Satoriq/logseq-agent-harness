import { cleanBannedWordsSetting } from '../../configuration/orchestrator-settings/index.ts';
import type { AppAccess } from '../../../../core/src/contracts/orchestrator-settings.ts';
import type { AutoApprove, Settings } from '../../configuration/orchestrator-settings/index.ts';
import type { PrivacyRules } from '../../policy/privacy-levels/index.ts';
import type { ServerDeps } from '../orchestrator-http-server/types.ts';
import { PAUSED_FEATURES } from '../../../../core/src/contracts/paused-features.ts';
import { badRequest } from '../http-error.ts';

/** What the audit log keeps of a saved setting. */
export type SettingChange = {
  tool: string;
  outcome: string;
  /** The graph whose privacy lists were stored. */
  syncedGraph?: string;
};

type UpdateContext = { settings: Settings; dependencies: ServerDeps };

/** Saves one setting, or returns undefined when this Orchestrator process does not have that part. */
type SettingUpdate = (value: unknown, context: UpdateContext) => Promise<SettingChange> | undefined;

type PrivacyState = Awaited<ReturnType<PrivacyRules['set']>>;

function updateAdvancedGraphTools(value: unknown, { settings }: UpdateContext): Promise<SettingChange> {
  return change('advancedGraphTools', settings.setAdvancedGraphTools(value), ({ enabled, localOnly }) =>
    enabled ? `on${localOnly ? ', local models only' : ''}` : 'off',
  );
}

/** The settings a request may change, by their key in the body. A request changes the first one it has. */
const SETTING_UPDATES: Readonly<Record<string, SettingUpdate>> = {
  ...(PAUSED_FEATURES.rawGraphTools ? {} : { advancedGraphTools: updateAdvancedGraphTools }),
  acceptedTerms: (value, { settings }) => change('acceptedTerms', settings.terms.accept(value), (version) => version),
  bannedWords: (value, { settings }) =>
    change('bannedWords', settings.setBannedWords(value), (words) => `${words.length} banned word(s)`),
  workerAuto: (value, { settings }) => change('workerAuto', settings.setWorkerAuto(value), describeAutoApprove),
  appAccess: (value, { settings }) => change('appAccess', settings.setAppAccess(value), describeAppAccess),
  workLimits: (value, { settings }) => change('workLimits', settings.setWorkLimits(value), () => 'updated'),
  apiTimeoutMinutes: (value, { settings }) =>
    change('apiTimeoutMinutes', settings.setApiTimeoutMinutes(value), (minutes) => `${minutes} minutes`),
  systemPrompt: (value, { settings }) => change('systemPrompt', settings.systemPrompt.choose(value), (id) => id),
  aiTagEnabled: (value, { settings }) => change('aiTagEnabled', settings.aiTag.setEnabled(value), describeSwitch),
  aiTagName: (value, { settings }) => change('aiTagName', settings.aiTag.rename(value), () => 'updated'),
  workerWeb: (value, { settings }) => change('workerWeb', settings.setWorkerWeb(value), describeSwitch),
  memoryWords: (value, { settings }) =>
    change('memoryWords', settings.setMemoryWords(value), (words) => `${words} words`),
  chatMemory: (value, { settings }) => change('chatMemory', settings.setChatMemory(value), () => 'updated'),
  chatHistory: (value, { settings }) =>
    change(
      'chatHistory',
      settings.chatHistory.save(value),
      ({ mentions, jobs }) => `mentions=${mentions} jobs=${jobs}`,
    ),
  claudeGoal: (value, { settings }) => change('claudeGoal', settings.setClaudeGoal(value), () => 'updated'),
  memoryAuto: (value, { settings }) => change('memoryAuto', settings.setMemoryAuto(value), describeSwitch),
  claudeSource: (value, { settings }) => change('claudeSource', settings.setClaudeSource(value), (source) => source),
  codexSource: (value, { settings }) => change('codexSource', settings.setCodexSource(value), (source) => source),
  worker: (value, { dependencies: { worker } }) => worker && change('worker', worker.set(value), describeModel),
  writeGraphs: (value, { dependencies: { privacy } }) =>
    privacy && change('writeGraphs', privacy.setWriteGraphs(value), (graphs) => `${graphs.length} graphs`),
  sandbox: (value, { settings }) =>
    change('sandbox', settings.setSandbox(value), ({ enabled }) => describeSwitch(enabled)),
  privacySync: (value, { settings, dependencies: { privacy } }) => privacy && syncPrivacy(value, settings, privacy),
  privacy: (value, { dependencies: { privacy } }) => privacy && change('privacy', privacy.set(value), describePrivacy),
  consult: (value, { dependencies: { consult } }) => consult && change('consult', consult.set(value), describeModel),
};

export async function applySettingUpdate(
  body: Record<string, unknown>,
  context: UpdateContext,
): Promise<SettingChange> {
  for (const [key, update] of Object.entries(SETTING_UPDATES)) {
    const saved = body[key] === undefined ? undefined : update(body[key], context);
    if (saved) return saved;
  }

  return change('autoApprove', context.settings.setAutoApprove(body.autoApprove), describeAutoApprove);
}

async function change<Saved>(
  tool: string,
  saving: Promise<Saved>,
  describe: (saved: Saved) => string,
): Promise<SettingChange> {
  return { tool, outcome: describe(await saving) };
}

/** The panel's lists for one graph, sent before every chat and after every edit. */
async function syncPrivacy(value: unknown, settings: Settings, privacy: PrivacyRules): Promise<SettingChange> {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) {
    throw badRequest('"privacySync" needs graph, rules and bannedWords');
  }

  const { graph, rules, staticRules, bannedWords } = value as Record<string, unknown>;
  if (bannedWords !== undefined) cleanBannedWordsSetting(bannedWords);

  const privacyState = await privacy.setForGraph(graph, rules, staticRules);
  // setForGraph has checked that `graph` is a graph name.
  const savedWords = bannedWords === undefined ? null : await settings.setBannedWords(bannedWords, graph as string);
  const wordsOutcome = savedWords ? `, ${savedWords.length} banned word(s)` : '';
  return {
    tool: 'privacy',
    outcome: `synced from the panel: ${describePrivacy(privacyState)}${wordsOutcome}`,
    syncedGraph: graph as string,
  };
}

function describeAutoApprove({ writes, edits, deletes }: AutoApprove): string {
  return `writes=${writes} edits=${edits} deletes=${deletes}`;
}

function describeAppAccess(access: AppAccess): string {
  const allowed = Object.entries(access).flatMap(([name, isAllowed]) => (isAllowed ? [name] : []));
  return allowed.length > 0 ? `allow ${allowed.join(', ')}` : 'ask for everything';
}

function describePrivacy({ local, cloud, none }: PrivacyState): string {
  return `local=${local.length} cloud=${cloud.length} none=${none.length}`;
}

function describeModel(model: { provider: string; model: string } | null): string {
  return model ? `${model.provider} ${model.model}` : 'off';
}

function describeSwitch(isOn: boolean): string {
  return isOn ? 'on' : 'off';
}
