import {
  KRAKEN_SEARCH,
  MAX_SEARCH_MODE_ID_CHARS,
  NORMAL_SEARCH,
  readSearchSettings,
  SEARCH_LIMIT_KEYS,
  SEARCH_MODE,
  SEARCH_RANGE,
} from '../../../../core/src/contracts/search-settings.ts';
import type { SearchChoice, SearchSettings } from '../../../../core/src/contracts/search-settings.ts';
import { readWorkLimits, WORK_DEFAULTS } from '../../../../core/src/contracts/work-limits.ts';
import type { WorkLimits } from '../../../../core/src/contracts/work-limits.ts';
import { readList, readRecord, readText } from '../../../../core/src/shared/field-readers.ts';
import { parseJsonObject } from '../../shared/json-utils.ts';
import { maxPicturesForSettings } from '../plugin-settings-schema/picture-limit-settings.ts';
import { BUILT_IN_MODE_NAME, MAX_CUSTOM_MODES, MAX_MODE_NAME_CHARS, NEW_MODE_NAME } from './search-modes-constants.ts';
import type { SearchMode, SearchModes, StoredSearchModes } from './types.ts';

export type { SearchMode, SearchModes, StoredSearchModes } from './types.ts';

/** The named ways to search that a chat can start from: two built-in ones, then the user's own. */

export function isBuiltInMode(id: string): boolean {
  return Object.hasOwn(BUILT_IN_MODE_NAME, id);
}

function savedLimits(stored: StoredSearchModes): WorkLimits {
  const { chatAnswersPerSearch, krakenLevelsUp, krakenLevelsDown, krakenReportTokens, krakenWeb } = stored;

  try {
    return readWorkLimits({ chatAnswersPerSearch, krakenLevelsUp, krakenLevelsDown, krakenReportTokens, krakenWeb });
  } catch {
    // The settings page reports what can't be read. Until it is changed, the defaults count.
    return WORK_DEFAULTS;
  }
}

/** Both start from the numbers on Logseq's settings page, so changing them there still counts. */
function builtInModes(stored: StoredSearchModes): SearchMode[] {
  const limits = savedLimits(stored);
  const found = {
    rrf: typeof stored.rrf === 'boolean' ? stored.rrf : NORMAL_SEARCH.rrf,
    pictures: Math.min(maxPicturesForSettings(stored), SEARCH_RANGE.pictures.max),
    chatAnswers: limits.chatAnswersPerSearch,
  };
  const kraken: SearchSettings = {
    ...KRAKEN_SEARCH,
    ...found,
    levelsUp: limits.krakenLevelsUp,
    levelsDown: limits.krakenLevelsDown,
    reportTokens: Math.min(limits.krakenReportTokens, SEARCH_RANGE.reportTokens.max),
    agentWeb: limits.krakenWeb,
  };
  return [
    { id: SEARCH_MODE.normal, name: BUILT_IN_MODE_NAME.normal, settings: { ...NORMAL_SEARCH, ...found } },
    { id: SEARCH_MODE.kraken, name: BUILT_IN_MODE_NAME.kraken, settings: kraken },
  ];
}

function readMode(value: unknown): SearchMode | null {
  const { id: savedId, name: savedName, settings } = readRecord(value);
  const id = readText(savedId);
  const name = readText(savedName)?.trim().slice(0, MAX_MODE_NAME_CHARS);
  if (!id || id.length > MAX_SEARCH_MODE_ID_CHARS || isBuiltInMode(id) || !name) return null;

  try {
    return { id, name, settings: readSearchSettings(settings) };
  } catch {
    // Damaged by hand or by a newer version. The other modes still work.
    return null;
  }
}

function customModes(value: unknown): SearchMode[] {
  const byId = new Map<string, SearchMode>();

  for (const saved of readList(value)) {
    const mode = readMode(saved);
    if (mode && !byId.has(mode.id)) byId.set(mode.id, mode);
  }

  return [...byId.values()].slice(0, MAX_CUSTOM_MODES);
}

export function readSearchModes(stored: StoredSearchModes): SearchModes {
  const { custom, defaultId } = readRecord(stored.prefSearchModes ? parseJsonObject(stored.prefSearchModes) : null);
  const list = [...builtInModes(stored), ...customModes(custom)];
  return { list, defaultId: list.find(({ id }) => id === defaultId)?.id ?? SEARCH_MODE.normal };
}

/** The built-in modes are left out: they come from the settings page each time. */
export function storedSearchModes({ list, defaultId }: SearchModes): string {
  return JSON.stringify({ custom: list.filter(({ id }) => !isBuiltInMode(id)), defaultId });
}

export function findMode({ list }: SearchModes, id: string): SearchMode | undefined {
  return list.find((mode) => mode.id === id);
}

type FilterChoice = Pick<SearchSettings, 'filterProvider' | 'filterModel' | 'filterEffort'>;

/** The filter belongs to the chat. Only a saved custom mode supplies its own reviewer. */
export function choiceOf({ id, settings }: SearchMode, filter?: FilterChoice): SearchChoice {
  if (filter && isBuiltInMode(id)) {
    const { filterProvider, filterModel, filterEffort } = filter;
    return { mode: id, settings: { ...settings, filterProvider, filterModel, filterEffort } };
  }

  return { mode: id, settings: { ...settings } };
}

export function normalMode({ list }: SearchModes): SearchMode {
  return (
    list.find(({ id }) => id === SEARCH_MODE.normal) ?? {
      ...{ id: SEARCH_MODE.normal, name: BUILT_IN_MODE_NAME.normal },
      settings: { ...NORMAL_SEARCH },
    }
  );
}

/** What a new chat starts with. */
export function defaultMode(modes: SearchModes): SearchMode {
  return findMode(modes, modes.defaultId) ?? normalMode(modes);
}

export function isSameSearch(first: SearchSettings, second: SearchSettings): boolean {
  const { agentLimits: a, ...main } = first;
  const b = second.agentLimits;
  if (a !== b && (!a || !b || SEARCH_LIMIT_KEYS.some((key) => a[key] !== b[key]))) return false;

  return (Object.keys(main) as (keyof typeof main)[]).every((key) => main[key] === second[key]);
}

export function canAddMode({ list }: SearchModes): boolean {
  return list.filter(({ id }) => !isBuiltInMode(id)).length < MAX_CUSTOM_MODES;
}

/** "New mode", then "New mode 2". */
function freeName({ list }: SearchModes): string {
  const taken = new Set(list.map(({ name }) => name));
  let name: string = NEW_MODE_NAME;
  for (let count = 2; taken.has(name); count += 1) name = `${NEW_MODE_NAME} ${count}`;

  return name;
}

export function withNewMode(
  modes: SearchModes,
  added: Pick<SearchMode, 'id' | 'settings'>,
): { modes: SearchModes; mode: SearchMode } {
  const mode = { ...added, name: freeName(modes) };
  return { modes: { ...modes, list: [...modes.list, mode] }, mode };
}

export function withChangedMode(
  modes: SearchModes,
  id: string,
  patch: Partial<Pick<SearchMode, 'name' | 'settings'>>,
): SearchModes {
  return { ...modes, list: modes.list.map((mode) => (mode.id === id ? { ...mode, ...patch } : mode)) };
}

/** Without the default one, new chats search as Normal again. */
export function withoutMode({ list, defaultId }: SearchModes, id: string): SearchModes {
  return { list: list.filter((mode) => mode.id !== id), defaultId: defaultId === id ? SEARCH_MODE.normal : defaultId };
}
