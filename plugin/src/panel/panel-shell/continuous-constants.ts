import type { ContinueStatus } from '../../../../core/src/contracts/chat-records.ts';

export const CONTINUOUS_CLASS = {
  button: 'lsai-icon lsai-continuous',
  list: 'lsai-continuous-list',
} as const;

/** In the order of the list and of the counters on the button. */
export const CONTINUOUS_GROUPS: readonly { state: ContinueStatus['state']; name: string }[] = [
  { state: 'warning', name: 'Needs attention' },
  { state: 'error', name: 'Errors and banned words' },
  { state: 'running', name: 'Running' },
  { state: 'finished', name: 'Finished' },
];

export const CONTINUOUS_TEXT = {
  title: 'Continue activity',
  limited: 'Limits hit',
  empty: 'No Continue chats in this Orchestrator session.',
  sampleTitle: 'Demo · Read-only conversation',
  heading: (name: string, count: number) => `${name} · ${count}`,
  counter: (name: string, count: number) => `${name} ${count}`,
  sample: (prompt: string, summary: string) => `You · ${prompt}\nAssistant · ${summary}`,
} as const;

export const CONTINUOUS_REFRESH_MS = 3000;

/** The list takes at most this part of the panel's height. */
export const CONTINUOUS_LIST_HEIGHT = { panelShare: 0.75, unknownPanelPx: 600 } as const;

/** The graph whose list also shows the sample chats. */
export const SAMPLE_GRAPH = 'Demo';
