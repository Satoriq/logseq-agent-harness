import type { ChatMeta } from '../../contracts/plugin-contracts.ts';
import { modelFreeOptions } from '../../workspace/tab-layout/index.ts';
import type { Tab } from '../../workspace/tab-layout/index.ts';

export function visibilityAction(state: {
  visible: boolean;
  busy: boolean;
  chatId: Tab['chatId'];
  streamOpen: boolean;
}): 'keep' | 'release' | 'load' | 'resume' | 'scroll' {
  if (!state.visible) return state.busy ? 'keep' : 'release';
  if (!state.chatId) return 'load';

  return state.streamOpen ? 'scroll' : 'resume';
}

/** What the tab holds of its own is for the chat it had, not for the one that is opened in it. */
export function forgetChoices(tab: Tab): void {
  Object.assign(tab, { provider: undefined, options: undefined, project: undefined } satisfies Partial<Tab>);
}

export function restoredChoices(tab: Tab, { provider, model, effort, options }: ChatMeta): Partial<Tab> | null {
  if (tab.provider || !provider) {
    const kept = modelFreeOptions(options);
    return !tab.options && kept ? { options: kept } : null;
  }

  return { provider, ...(model && { model }), ...(effort && { effort }), ...(options && { options }) };
}

export function shareSubject(chatId: Tab['chatId'], providerId: string) {
  return chatId && providerId ? { chatId, providerId } : null;
}
