import { MODE_PROMPTS } from '../../../../core/src/contracts/mode-prompts.ts';
import { parseSystemPromptId } from '../../../../core/src/contracts/system-prompts.ts';
import type { SystemPromptId } from '../../../../core/src/contracts/system-prompts.ts';
import { secretStoreFailure } from '../../security/keychain-secrets/index.ts';
import { HTTP_STATUS } from '../../../../core/src/contracts/http-status.ts';
import { SettingsError } from '../../configuration/orchestrator-settings/index.ts';
import type { Settings } from '../../configuration/orchestrator-settings/index.ts';
import { InstructionsError, MAX_INSTRUCTION_CHARS, MAX_RULES_CHARS } from '../../prompts/custom-instructions.ts';
import type { Instructions } from '../../prompts/custom-instructions.ts';
import type { ApiKeys, ServerDeps } from '../orchestrator-http-server/types.ts';
import { optionalString, readJsonBody } from '../request-body.ts';
import { badRequest, HttpError, notFound } from '../http-error.ts';
import { recordSettingChange } from './route-context.ts';
import type { RouteContext, Routes } from './route-context.ts';
import { applySettingUpdate } from './setting-updates.ts';
import { rememberWindowLists } from './window-routes.ts';

const MAX_KEY_PROVIDER_ID_CHARS = 40;

/** Settings that change how the ready @ai process is started, so a new one is made ready at once. */
const QUICK_REPLY_SETTINGS: ReadonlySet<string> = new Set(['codexSource', 'claudeSource', 'systemPrompt']);

/** What the user chooses in the panel: settings, API keys and their own instructions. */
export const SETTINGS_ROUTES: Routes = {
  'GET memory-suggestions': async ({ dependencies, reply }) =>
    reply({ cards: (await dependencies.chatMemory?.cards()) ?? [] }),
  'POST memory-suggestions/:id': async ({ request, resourceId, dependencies, reply }) => {
    const body = await readJsonBody(request);
    if (!dependencies.chatMemory) throw notFound();
    if (body.decision !== 'apply' && body.decision !== 'deny') throw badRequest('Choose apply or deny');

    try {
      await dependencies.chatMemory.decision(resourceId, body.decision === 'apply');
    } catch {
      throw badRequest('Memory, chat or graph changed, or the write failed. Check AI Memory before retrying.');
    }

    reply({ ok: true });
  },
  'GET mode-prompts/:id': modePrompt,
  'POST mode-prompts/:id': modePrompt,
  'GET settings': async (context) => {
    const settings = await settingsForOpenGraph(context);
    context.reply(await describeSettings(context.dependencies, settings));
  },
  'POST settings': updateSettings,
  'GET keys': async (context) => {
    context.reply({ keys: await requireApiKeys(context).list() });
  },
  'POST keys': changeApiKey,
  'GET instructions': async (context) => {
    context.reply(await describeInstructions(context.dependencies, requireInstructions(context)));
  },
  'POST instructions': updateInstructions,
};

/** What's shown and saved here is per graph. With nothing open, it stays on the last one. */
async function settingsForOpenGraph({ dependencies, scope }: RouteContext): Promise<Settings> {
  const { settings, followGraph, followActiveGraph } = dependencies;
  if (!settings) throw notFound();

  const follow = scope === 'plugin' ? (followActiveGraph ?? followGraph) : followGraph;
  await follow?.().catch(() => undefined);
  return settings;
}

async function modePrompt(context: RouteContext) {
  const { dependencies, resourceId, request, reply } = context;
  const key = MODE_PROMPTS.find((id) => id === resourceId);
  const { settings } = dependencies;
  if (!key || !settings) throw notFound();

  if (request.method === 'POST') {
    const { text } = await readJsonBody(request);

    try {
      await settings.setModePrompt(key, text);
    } catch (error) {
      throw error instanceof SettingsError ? badRequest(error.message) : error;
    }

    if (key === 'mention') dependencies.worker?.warm();

    recordSettingChange(dependencies, 'mode_prompt', 'saved');
  }

  reply({ text: await settings.modePrompt(key) });
}

async function updateSettings(context: RouteContext): Promise<void> {
  const { request, url, dependencies, reply } = context;
  const settings = await settingsForOpenGraph(context);
  const body = await readJsonBody(request);

  try {
    const { tool, outcome, syncedGraph } = await applySettingUpdate(body, { settings, dependencies });
    recordSettingChange(dependencies, tool, outcome);
    if (syncedGraph !== undefined) await rememberWindowLists(dependencies, url, syncedGraph);

    if (QUICK_REPLY_SETTINGS.has(tool)) dependencies.worker?.warm();
  } catch (error) {
    throw error instanceof SettingsError ? badRequest(error.message) : error;
  }

  reply(await describeSettings(dependencies, settings));
}

async function describeSettings(dependencies: ServerDeps, settings: Settings) {
  const { consult, worker, codex, privacy } = dependencies;
  return {
    consult: modelChoice(await consult?.target()),
    worker: modelChoice(await worker?.target()),
    graph: settings.graph,
    writable: dependencies.writable === true,
    autoApprove: await settings.autoApprove(),
    advancedGraphTools: await settings.advancedGraphTools(),
    // Unreadable words still stop every message. The panel needs this answer to send its own list again.
    bannedWords: await settings.bannedWords().catch(() => []),
    workerAuto: await settings.workerAuto(),
    appAccess: await settings.appAccess(),
    aiTagEnabled: await settings.aiTag.isEnabled(),
    workerWeb: await settings.workerWeb(),
    workLimits: await settings.workLimits(),
    apiTimeoutMinutes: await settings.apiTimeoutMinutes(),
    sandbox: await settings.sandbox(),
    memoryWords: await settings.memoryWords(),
    chatMemory: await settings.chatMemory(),
    chatHistory: await settings.chatHistory.access(),
    claudeGoal: await settings.claudeGoal(),
    memoryAuto: await settings.memoryAuto(),
    systemPrompt: await settings.systemPrompt.chosen(),
    ...(codex ? { codex: await codex.status() } : {}),
    ...(privacy ? { privacy: privacy.state() } : {}),
  };
}

function modelChoice(
  target: { provider: { id: string }; model: string; effort?: string; fast?: boolean } | null | undefined,
) {
  return target
    ? {
        provider: target.provider.id,
        model: target.model,
        ...(target.fast ? { fast: true } : {}),
        ...(target.effort ? { effort: target.effort } : {}),
      }
    : null;
}

function requireApiKeys({ dependencies }: RouteContext): ApiKeys {
  if (!dependencies.apiKeys) throw notFound();

  return dependencies.apiKeys;
}

/** The response says which keys are set, never a key. */
async function changeApiKey(context: RouteContext): Promise<void> {
  const apiKeys = requireApiKeys(context);
  const body = await readJsonBody(context.request);
  const providerId = optionalString(body, 'provider', MAX_KEY_PROVIDER_ID_CHARS);
  if (!providerId) throw badRequest('"provider" is required');

  const isRemoval = body.remove === true;
  const key = typeof body.key === 'string' ? body.key.trim() : '';
  const outcome = isRemoval ? await apiKeys.remove(providerId) : await apiKeys.save(providerId, key);
  if (outcome === 'unknown') throw badRequest(`unknown provider "${providerId}"`);

  // Never echo the key back, even in an error.
  if (outcome === 'invalid') {
    throw badRequest("That doesn't look like an API key: paste it as one line, without spaces.");
  }

  if (outcome === 'refused') {
    throw badRequest(
      'The provider refused this key, so it was not saved. Copy the whole key again, or make a new one.',
    );
  }

  if (outcome === 'failed') {
    throw new HttpError(HTTP_STATUS.badGateway, secretStoreFailure(isRemoval ? 'remove' : 'save'));
  }

  recordSettingChange(context.dependencies, 'apiKey', `${outcome} ${providerId}`);
  context.reply({ keys: await apiKeys.list() });
}

function requireInstructions({ dependencies }: RouteContext): Instructions {
  if (!dependencies.instructions) throw notFound();

  return dependencies.instructions;
}

async function updateInstructions(context: RouteContext): Promise<void> {
  const instructions = requireInstructions(context);
  const body = await readJsonBody(context.request);
  const systemPrompt = namedSystemPrompt(body);

  try {
    await saveInstructions({ dependencies: context.dependencies, instructions, systemPrompt }, body);
  } catch (error) {
    throw error instanceof InstructionsError ? badRequest(error.message) : error;
  }

  context.reply(await describeInstructions(context.dependencies, instructions, systemPrompt));
}

/** The prompt an edit was made to: the user can pick another one while the editor is open. */
function namedSystemPrompt({ systemPrompt }: Record<string, unknown>): SystemPromptId | undefined {
  if (systemPrompt === undefined) return undefined;

  const id = parseSystemPromptId(systemPrompt);
  if (id === null) throw badRequest('"systemPrompt" must name one of the system prompts');

  return id;
}

type InstructionsUpdate = {
  dependencies: ServerDeps;
  instructions: Instructions;
  systemPrompt: SystemPromptId | undefined;
};

/** Audits the length only: the audit log never holds text. */
async function saveInstructions(
  { dependencies, instructions, systemPrompt }: InstructionsUpdate,
  body: Record<string, unknown>,
): Promise<void> {
  if (body.rules === undefined) {
    const saved = await instructions.set(body.text);
    recordSettingChange(dependencies, 'instructions', `saved ${saved.text.length} chars`);
    return;
  }

  const saved = await instructions.setRules(body.rules, systemPrompt);
  const outcome = saved.edited ? `saved ${saved.text.length} chars` : 'default';
  recordSettingChange(dependencies, 'rules', `${saved.systemPrompt}: ${outcome}`);
}

async function describeInstructions(
  { memoryPage }: ServerDeps,
  instructions: Instructions,
  systemPrompt?: SystemPromptId,
) {
  const { text, updatedAt } = await instructions.get();
  const rules = await instructions.rules(systemPrompt);
  return {
    text,
    updatedAt,
    maxChars: MAX_INSTRUCTION_CHARS,
    builtIn: rules.builtIn,
    systemPrompt: rules.systemPrompt,
    rules: rules.text,
    rulesEdited: rules.edited,
    maxRules: MAX_RULES_CHARS,
    memoryPage: memoryPage ?? null,
  };
}
