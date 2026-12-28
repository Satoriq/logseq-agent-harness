import { MEMORY_REVIEW_COMMAND } from '../../../../core/src/contracts/chat-records.ts';
import type { OtherModel } from '../../../../core/src/contracts/chat-records.ts';
import type { WorkLimits } from '../../../../core/src/contracts/work-limits.ts';
import {
  chatCommand,
  DEFAULT_CLAUDE_GOAL,
  supportsChatCommands,
} from '../../../../core/src/contracts/chat-commands.ts';
import { SEARCH_MODE, searchSettingsOf } from '../../../../core/src/contracts/search-settings.ts';
import { splitQuestion } from '../../../../core/src/tools/search-scope.ts';
import { WORK_DEFAULTS } from '../../../../core/src/contracts/work-limits.ts';
import { omitUndefined } from '../../../../core/src/shared/objects.ts';
import { HTTP_STATUS } from '../../../../core/src/contracts/http-status.ts';
import type { ModelInfo, Provider } from '../../providers/provider-types.ts';
import { TurnError } from './turn-error.ts';
import type { OtherTurnModel, PreparedTurn, StartTurnInput, TurnRunnerOptions } from './types.ts';

/** Checks a request against what its provider can do, before anything is stored or queued. */
export async function prepareTurn(
  provider: Provider,
  input: StartTurnInput,
  {
    limits = WORK_DEFAULTS,
    goalSettings,
  }: { limits?: typeof WORK_DEFAULTS; goalSettings?: TurnRunnerOptions['claudeGoal'] } = {},
): Promise<PreparedTurn> {
  checkCount(input, limits);
  const availableModels = await provider.models();
  const options = input.options ?? {};
  const selectedModel = selectModel(provider, availableModels, input.model);
  const command = commandFor(input, provider);
  const web = command !== 'plan' && input.web === true;
  if (web && !provider.webSearch) throw badRequest(`web search isn't available for ${provider.label}`);

  if (!selectedModel.efforts.includes(input.effort)) {
    throw modelError(provider, `effort "${input.effort}" is not supported by ${selectedModel.id}`);
  }

  const planner = plannerFor(input, command);
  if (planner !== undefined) selectModel(provider, availableModels, planner);

  checkAttachments(provider, input);

  return {
    limits,
    contextWindowTokens: selectedModel.contextWindowTokens,
    provider,
    modelId: selectedModel.id,
    web,
    kraken: useKraken(input, command),
    ...omitUndefined({
      planner,
      command,
      claudeGoal: await selectedGoal(command, provider, goalSettings),
    }),
    options,
  };
}

/** Only the user's own message is planned, never the run of a job or another agent. */
function plannerFor({ planner, mode }: StartTurnInput, command: PreparedTurn['command']): string | undefined {
  return mode || command ? undefined : planner;
}

function selectModel(provider: Provider, models: readonly ModelInfo[], requested: string | undefined): ModelInfo {
  const selected = models.find((model) => model.id === (requested ?? models[0]?.id));
  if (!selected) throw modelError(provider, `unknown model "${requested ?? ''}" for provider "${provider.id}"`);

  return selected;
}

function modelError(provider: Provider, message: string): TurnError {
  return provider.catalogError ? new TurnError(HTTP_STATUS.badGateway, provider.catalogError) : badRequest(message);
}

function checkAttachments(provider: Provider, input: StartTurnInput): void {
  if (!provider.pdfInput && input.attachments?.some((item) => item.type === 'pdf')) {
    throw badRequest(`${provider.label} cannot receive PDFs directly. Update the panel or attach page images.`);
  }

  if (input.attachments?.some((item) => item.type === 'image') && provider.imageInput !== true) {
    throw badRequest(
      `${provider.label} cannot receive image attachments. Choose Codex, Ollama, or a vision-capable API model.`,
    );
  }
}

function badRequest(message: string): TurnError {
  return new TurnError(HTTP_STATUS.badRequest, message);
}

function checkCount(input: StartTurnInput, limits: typeof WORK_DEFAULTS): void {
  const count = input.contextItems?.length ?? input.contextUuids.length;

  if (limits.contextItems && count > limits.contextItems) {
    throw badRequest(
      `Selected ${count} items. Increase the ${limits.contextItems} item limit in Settings or attach fewer notes.`,
    );
  }
}

function commandFor(input: StartTurnInput, provider: Provider) {
  const { query } = splitQuestion(input.text);
  const command = input.mode ? undefined : chatCommand(query);
  if (command && !supportsChatCommands(provider.id)) throw badRequest('Choose Codex or Claude for this command.');

  if (command && query.trim() === `/${command}`) {
    throw badRequest(`Add a task after /${command}.`);
  }

  return command;
}

export async function prepareRequest(
  options: TurnRunnerOptions,
  input: StartTurnInput,
  requireProvider: (id: string) => Provider,
) {
  const provider = requireProvider(input.providerId);
  const limits = await options.limits?.();
  const prepared = await prepareTurn(provider, input, { limits, goalSettings: options.claudeGoal });
  if (prepared.command === 'goal' && options.modePrompt) prepared.goalPrompt = await options.modePrompt('goal');
  if (!input.continueMode || input.mode || input.text === MEMORY_REVIEW_COMMAND) return prepared;

  if (!supportsChatCommands(provider.id)) {
    throw new TurnError(HTTP_STATUS.badRequest, 'Continue requires Claude or Codex.');
  }

  if (options.modePrompt) prepared.continuePrompt = await options.modePrompt('continue');

  const { second, checker } = input.continueMode;
  const place = { primary: provider, limits, requireProvider };
  prepared.continuation = {
    input,
    ...omitUndefined({
      backup: await prepareOther(input, second, place),
      // A check gets text only and never searches.
      checker: await prepareOther({ ...input, attachments: [], web: false }, checker, place),
    }),
  };
  return prepared;
}

type OtherPlace = {
  primary: Provider;
  limits: WorkLimits | undefined;
  requireProvider: (id: string) => Provider;
};

/** Checks the other provider of Continue before the first one starts, not hours later when it is needed. */
async function prepareOther(
  input: StartTurnInput,
  other: OtherModel | undefined,
  { primary, limits, requireProvider }: OtherPlace,
): Promise<OtherTurnModel | undefined> {
  if (!other) return undefined;

  if (other.provider !== (primary.id === 'claude' ? 'codex' : 'claude')) {
    throw new TurnError(HTTP_STATUS.badRequest, 'Choose the other CLI provider for Continue.');
  }

  const provider = requireProvider(other.provider);
  const { effort, model } = other;
  const web = Boolean(input.web && provider.webSearch);
  const request = { ...input, providerId: provider.id, model, effort, planner: undefined, web };
  const prepared = await prepareTurn(provider, request, { limits });
  const { modelId, contextWindowTokens } = prepared;
  return { provider, modelId, contextWindowTokens, web: prepared.web, effort };
}

async function selectedGoal(
  command: PreparedTurn['command'],
  provider: Provider,
  read: TurnRunnerOptions['claudeGoal'],
) {
  if (command !== 'goal' || provider.id !== 'claude') return undefined;

  return (await read?.()) ?? DEFAULT_CLAUDE_GOAL;
}

function useKraken(input: StartTurnInput, command: PreparedTurn['command']) {
  const isMessage = !input.mode && !command && input.text !== MEMORY_REVIEW_COMMAND;
  return isMessage && input.options?.search?.mode !== SEARCH_MODE.normal && searchSettingsOf(input.options).agent;
}
