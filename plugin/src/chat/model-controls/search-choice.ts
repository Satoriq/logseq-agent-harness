import { defaultFilter, readSearchChoice } from '../../../../core/src/contracts/search-settings.ts';
import type { SearchChoice } from '../../../../core/src/contracts/search-settings.ts';
import { choiceOf, defaultMode, findMode, isSameSearch, normalMode } from '../../settings/search-modes/index.ts';
import type { SearchModes } from '../../settings/search-modes/index.ts';
import type { Tab } from '../../workspace/tab-layout/types';
import { MODEL_CONTROLS_TEXT } from './model-controls-constants.ts';

const TEXT = MODEL_CONTROLS_TEXT.search;

function keptChoice({ options }: Pick<Tab, 'options'>): SearchChoice | null {
  if (!options?.search) return null;

  try {
    return readSearchChoice(options.search);
  } catch {
    // Tabs are saved as text, so what is damaged in it counts as not chosen.
    return null;
  }
}

/** A new chat starts with the default mode. One from before there were modes goes on as it was. */
export function searchChoiceOf(tab: Pick<Tab, 'options' | 'chatId'>, modes: SearchModes, provider = ''): SearchChoice {
  return (
    keptChoice(tab) ?? choiceOf(tab.chatId === null ? defaultMode(modes) : normalMode(modes), defaultFilter(provider))
  );
}

/** `isOn` while the chat searches in another way than chats normally do. */
export function searchButton(
  { mode, settings }: SearchChoice,
  modes: SearchModes,
): { isOn: boolean; title: string; label: string } {
  const picked = findMode(modes, mode);
  const isChanged = picked === undefined || !isSameSearch(choiceOf(picked, settings).settings, settings);
  const name = picked?.name ?? TEXT.ownSettings;
  const label = TEXT.label(isChanged && picked ? TEXT.changed(name) : name);
  return {
    isOn: !isSameSearch(settings, choiceOf(normalMode(modes), settings).settings),
    title: `${label}\n${settings.agent ? TEXT.withAgent : TEXT.withoutAgent}`,
    label,
  };
}
