import type { ChatStatus } from '../../chat/chat-view/chat-status.ts';
import type { Tab } from '../../workspace/tab-layout/index.ts';
import { TAB_STRIP_TEXT } from './tab-strip-constants.ts';

export type TabPresentation = {
  title: string;
  accessibleTitle: string;
  isActive: boolean;
  isFocused: boolean;
  status: ChatStatus | null;
};

export type TabPresentationInput = {
  tab: Tab;
  activeTabId: string;
  focusedTabId: string | null;
  title: string;
  status: ChatStatus | null;
};

/** The most urgent comes first. A chat that only works isn't worth a scroll. */
const EDGE_STATUSES: readonly ChatStatus[] = ['banned', 'failed', 'waiting', 'finished'];

/** What the arrow at one end of the row says about the tabs scrolled away behind it. */
export function edgeStatus(hidden: readonly ChatStatus[]): ChatStatus | null {
  return EDGE_STATUSES.find((status) => hidden.includes(status)) ?? null;
}

/** Separates tab state from DOM construction so selection semantics stay unit-testable. */
export function describeTab(input: TabPresentationInput): TabPresentation {
  return {
    title: input.title,
    accessibleTitle: input.status ? TAB_STRIP_TEXT.withStatus(input.title, input.status) : input.title,
    isActive: input.tab.id === input.activeTabId,
    isFocused: input.tab.id === input.focusedTabId,
    status: input.status,
  };
}
