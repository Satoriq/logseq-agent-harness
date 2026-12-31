import { SIZE_LIMITS } from '../../../../core/src/contracts/chat-memory.ts';
import type { MemoryOptions } from '../../../../core/src/contracts/chat-memory.ts';
import { PAUSED_FEATURES } from '../../../../core/src/contracts/paused-features.ts';
import { isRecord } from '../../../../core/src/shared/guards.ts';
import { HOURS_PER_DAY, MINUTES_PER_HOUR } from '../../../../core/src/shared/units.ts';
import { BannedWordError, cleanBannedWords } from '../../policy/banned-words/index.ts';
import type { AdvancedGraphTools, AppAccess, AutoApprove, ModelChoice, SandboxChoice } from './types.ts';

/** Checks what the panel sends, and what the file holds, before the Orchestrator acts on it. */

export class SettingsError extends Error {}

/** API-key turns get a safety deadline; CLI and local-model turns do not. */
export const DEFAULT_API_TIMEOUT_MINUTES = 60;
export const MIN_API_TIMEOUT_MINUTES = 1;
export const MAX_API_TIMEOUT_MINUTES = HOURS_PER_DAY * MINUTES_PER_HOUR;

export const NO_SANDBOX: SandboxChoice = {
  enabled: false,
  failIfUnavailable: false,
  allowUnsandboxedCommands: false,
  autoAllowBashIfSandboxed: false,
};

export function parseMemoryOptions(value: unknown): MemoryOptions {
  if (!isRecord(value)) throw new SettingsError('Invalid memory preferences');

  const { cloud, local, model, limit } = value;

  if (
    typeof cloud !== 'boolean' ||
    typeof local !== 'boolean' ||
    typeof limit !== 'number' ||
    !SIZE_LIMITS.includes(limit)
  ) {
    throw new SettingsError('Invalid memory preferences');
  }

  return { cloud, local, limit, model: parseMemoryModel(model) };
}

function parseMemoryModel(model: unknown): ModelChoice | null {
  if (model === null) return null;

  if (
    !isRecord(model) ||
    typeof model.provider !== 'string' ||
    typeof model.model !== 'string' ||
    !model.model ||
    !model.provider
  ) {
    throw new SettingsError('Invalid memory model');
  }

  return { provider: model.provider, model: model.model };
}

export function cleanAutoApprove(raw: unknown): AutoApprove {
  const autoApprove = raw as Partial<AutoApprove> | null;

  if (
    autoApprove === null ||
    typeof autoApprove !== 'object' ||
    typeof autoApprove.writes !== 'boolean' ||
    typeof autoApprove.edits !== 'boolean' ||
    typeof autoApprove.deletes !== 'boolean'
  ) {
    throw new SettingsError('"autoApprove" needs writes, edits and deletes, each true or false');
  }

  return { writes: autoApprove.writes, edits: autoApprove.edits, deletes: autoApprove.deletes };
}

export function cleanAppAccess(raw: unknown): AppAccess {
  const access = isRecord(raw) ? raw : {};
  const [add, edit, remove, imports] = [access.add, access.edit, access.delete, access.import];

  if ([add, edit, remove, imports].some((value) => typeof value !== 'boolean')) {
    throw new SettingsError('"appAccess" needs add, edit, delete and import, each true or false');
  }

  return { add: add === true, edit: edit === true, delete: remove === true, import: imports === true };
}

const RAW_GRAPH_TOOLS_OFF: AdvancedGraphTools = { enabled: false, localOnly: false };

/** What the file holds for one graph. Off while the feature is paused, for a graph without one, and when damaged. */
export function savedAdvancedGraphTools(entry: unknown): AdvancedGraphTools {
  if (PAUSED_FEATURES.rawGraphTools || entry === undefined) return { ...RAW_GRAPH_TOOLS_OFF };

  try {
    return cleanAdvancedGraphTools(entry);
  } catch {
    return { ...RAW_GRAPH_TOOLS_OFF };
  }
}

export function cleanAdvancedGraphTools(raw: unknown): AdvancedGraphTools {
  const settings = raw as Partial<AdvancedGraphTools> | null;

  if (
    settings === null ||
    typeof settings !== 'object' ||
    typeof settings.enabled !== 'boolean' ||
    (settings.localOnly !== undefined && typeof settings.localOnly !== 'boolean')
  ) {
    throw new SettingsError('"advancedGraphTools" needs enabled and optional localOnly, each true or false');
  }

  // Versions before the local-only switch saved no field, so preserve their chosen scope. Their
  // old per-graph `banWords` now live in the global list (see bannedWords()).
  return { enabled: settings.enabled, localOnly: settings.localOnly === true };
}

export function cleanBannedWordsSetting(raw: unknown): string[] {
  try {
    return cleanBannedWords(raw);
  } catch (error) {
    if (error instanceof BannedWordError) throw new SettingsError(error.message);

    throw error;
  }
}

export function cleanSandbox(raw: unknown): SandboxChoice {
  const sandboxChoice = raw as Partial<SandboxChoice> | null;

  if (
    sandboxChoice === null ||
    typeof sandboxChoice !== 'object' ||
    (Object.keys(NO_SANDBOX) as (keyof SandboxChoice)[]).some(
      (settingName) => typeof sandboxChoice[settingName] !== 'boolean',
    )
  ) {
    throw new SettingsError(
      '"sandbox" needs enabled, failIfUnavailable, allowUnsandboxedCommands and autoAllowBashIfSandboxed, each true or false',
    );
  }

  return {
    enabled: sandboxChoice.enabled as boolean,
    failIfUnavailable: sandboxChoice.failIfUnavailable as boolean,
    allowUnsandboxedCommands: sandboxChoice.allowUnsandboxedCommands as boolean,
    autoAllowBashIfSandboxed: sandboxChoice.autoAllowBashIfSandboxed as boolean,
  };
}

export function cleanApiTimeoutMinutes(raw: unknown): number {
  if (
    !Number.isInteger(raw) ||
    (raw as number) < MIN_API_TIMEOUT_MINUTES ||
    (raw as number) > MAX_API_TIMEOUT_MINUTES
  ) {
    throw new SettingsError(
      `"apiTimeoutMinutes" must be a whole number from ${MIN_API_TIMEOUT_MINUTES} to ${MAX_API_TIMEOUT_MINUTES}`,
    );
  }

  return raw as number;
}

export function textItems(value: unknown): string[] {
  return Array.isArray(value) ? value.filter((item): item is string => typeof item === 'string') : [];
}

/** The per-graph lists kept before the list became global, joined without repeating a word. */
export function joinedGraphBannedWords(toolsByGraph: unknown): string[] {
  if (toolsByGraph === null || typeof toolsByGraph !== 'object') return [];

  const wordsByKey = new Map<string, string>();

  for (const entry of Object.values(toolsByGraph as Record<string, unknown>)) {
    for (const word of textItems((entry as { banWords?: unknown } | null)?.banWords).map((item) => item.trim())) {
      const key = word.toLocaleLowerCase();
      if (word !== '' && !wordsByKey.has(key)) wordsByKey.set(key, word);
    }
  }

  return [...wordsByKey.values()];
}
