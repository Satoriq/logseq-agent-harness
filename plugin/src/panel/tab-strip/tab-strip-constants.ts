import type { ChatStatus } from '../../chat/chat-view/chat-status.ts';

const STATUS_TEXT: Readonly<Record<ChatStatus, string>> = {
  banned: 'a banned word needs your answer',
  waiting: 'waiting for your approval',
  working: 'working',
  failed: 'failed',
  finished: 'finished',
};

export const TAB_STRIP_CLASS = {
  strip: 'lsai-tab-strip',
  scroll: 'lsai-tab-scroll',
  tabList: 'lsai-tabs',
  tabItem: 'lsai-tab-item',
  tab: 'lsai-tab',
  label: 'lsai-tab-label',
  closeButton: 'lsai-tab-close',
  newTabButton: 'lsai-tab-new',
  active: 'lsai-on',
  focused: 'lsai-focus',
  status: 'lsai-tab-status',
  edgeStatus: 'lsai-tab-status lsai-tab-edge',
  hover: 'lsai-tab-hover',
  dragMark: 'lsai-drop',
  dragGhost: 'lsai-ghost',
  dragging: 'lsai-dragging',
} as const;

export const TAB_STRIP_TEXT = {
  left: 'Scroll tabs left',
  right: 'Scroll tabs right',
  closeTab: 'Close this tab',
  newTab: 'New chat in a new tab',
  withStatus: (title: string, status: ChatStatus): string => `${title} (${STATUS_TEXT[status]})`,
} as const;

/** An arrow covers this much of its end of the row. */
export const SCROLL_BUTTON_WIDTH_PX = 24;

export const TAB_STRIP_ICON_SIZE = { scroll: 18, close: 12, newTab: 14 } as const;

export function tabElementId(tabId: string): string {
  return `lsai-tab-${tabId}`;
}

export function tabPanelId(tabId: string): string {
  return `lsai-panel-${tabId}`;
}
