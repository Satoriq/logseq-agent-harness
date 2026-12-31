import { MAX_FOUND_CHAT_ANSWERS } from './found-notes.ts';

/** Shared by the Logseq settings form and Orchestrator validation. Zero has a field-specific meaning. */
export const WORK_DEFAULTS = {
  apiToolRounds: 20,
  apiTimeMinutes: 0,
  stopAtApiTimeout: false,
  consultationWaitSeconds: 300,
  retryAttempts: 2,
  orchestratorWaitSeconds: 20,
  graphWaitSeconds: 0,
  catalogWaitSeconds: 0,
  cliWindowTokens: 0,
  toolPercent: 5,
  attachedPercent: 25,
  cliMemoryWords: 0,
  memoryPercent: 5,
  contextItems: 0,
  queueSize: 0,
  resourceWarningGB: 10,
  krakenLevelsUp: 2,
  krakenLevelsDown: 2,
  krakenReportTokens: 100_000,
  krakenWeb: true,
  chatAnswersPerSearch: MAX_FOUND_CHAT_ANSWERS,
};

export type WorkLimits = typeof WORK_DEFAULTS;
export type LimitKey = keyof WorkLimits;
export const LIMIT_KEYS = Object.keys(WORK_DEFAULTS) as LimitKey[];
type SwitchKey = { [Key in LimitKey]: WorkLimits[Key] extends boolean ? Key : never }[LimitKey];
/** What is on or off instead of a number, with the message for anything else. */
const SWITCH_ERRORS: Record<SwitchKey, string> = {
  stopAtApiTimeout: 'Choose whether to stop at the API timeout.',
  krakenWeb: 'Choose whether Kraken may search the web.',
};
const DAY_MINUTES = 1440;
const MAX_TIMER_SECONDS = 2_147_483;
const PERCENT = 100;
export const MAX_KRAKEN_LEVELS = 10;
/** Follow links until none are left. A number, because the panel sends the limits as JSON, which has no Infinity. */
export const KRAKEN_ALL_LEVELS = -1;
const KRAKEN_ALL_LEVELS_CHOICE = 'Infinite';
export const KRAKEN_LEVEL_CHOICES: string[] = [
  ...Array.from({ length: MAX_KRAKEN_LEVELS + 1 }, (_, level) => String(level)),
  KRAKEN_ALL_LEVELS_CHOICE,
];

export function isKrakenLevel(key: LimitKey): boolean {
  return key === 'krakenLevelsUp' || key === 'krakenLevelsDown';
}

/** The choice that shows a saved level in a list. */
export function krakenLevelChoice(level: number): string {
  return level === KRAKEN_ALL_LEVELS ? KRAKEN_ALL_LEVELS_CHOICE : String(level);
}

/** The level behind one of KRAKEN_LEVEL_CHOICES. */
export function levelOfChoice(choice: string): number {
  return choice === KRAKEN_ALL_LEVELS_CHOICE ? KRAKEN_ALL_LEVELS : Number(choice);
}

export function isLimitSwitch(key: LimitKey): key is SwitchKey {
  return Object.hasOwn(SWITCH_ERRORS, key);
}

function highest(key: LimitKey): number {
  if (key === 'apiTimeMinutes') return DAY_MINUTES;
  if (key.endsWith('Seconds')) return MAX_TIMER_SECONDS;
  if (key.endsWith('Percent')) return PERCENT;
  if (isKrakenLevel(key)) return MAX_KRAKEN_LEVELS;
  if (key === 'chatAnswersPerSearch') return MAX_FOUND_CHAT_ANSWERS;

  return Number.MAX_SAFE_INTEGER;
}

function numberSetting(key: LimitKey, value: unknown): number {
  const parsed = typeof value === 'string' && value.trim() ? Number(value) : value;
  const min = key === 'orchestratorWaitSeconds' ? 1 : 0;

  if (typeof parsed !== 'number' || !Number.isSafeInteger(parsed) || parsed < min || parsed > highest(key)) {
    throw new Error(`${key} must be a whole number between ${min} and ${highest(key)}.`);
  }

  return parsed;
}

function levelSetting(key: LimitKey, value: unknown): number {
  return value === KRAKEN_ALL_LEVELS_CHOICE || value === KRAKEN_ALL_LEVELS
    ? KRAKEN_ALL_LEVELS
    : numberSetting(key, value);
}

function switchSetting(key: SwitchKey, value: unknown): boolean {
  if (typeof value !== 'boolean') throw new Error(SWITCH_ERRORS[key]);

  return value;
}

export function readWorkLimits(input: unknown): WorkLimits {
  if (typeof input !== 'object' || input === null || Array.isArray(input)) throw new Error('Expected work limits.');

  const limits = { ...WORK_DEFAULTS };

  for (const key of LIMIT_KEYS) {
    const value: unknown = (input as Record<string, unknown>)[key];
    if (value === undefined) continue;
    if (isLimitSwitch(key)) limits[key] = switchSetting(key, value);
    else limits[key] = isKrakenLevel(key) ? levelSetting(key, value) : numberSetting(key, value);
  }

  if (limits.attachedPercent + limits.memoryPercent >= PERCENT) {
    throw new Error('Attached notes and memory must leave some of the context window for the conversation.');
  }

  return limits;
}
