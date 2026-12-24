import type { CurrentContextPage } from '../context-chips/index.ts';
import { RELATED_PAGE_SUGGESTION } from './chat-suggestions-constants.ts';
import type { SwitchSuggestion } from './chat-suggestions-constants.ts';

/** The browser-local engine has no tool that links notes or moves them, so it doesn't offer this. */
export function journalSuggestion(page: CurrentContextPage, isBrowserLocal: boolean): SwitchSuggestion | null {
  return page?.isJournal && !isBrowserLocal ? RELATED_PAGE_SUGGESTION : null;
}
