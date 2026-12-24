import type { ShortcutState } from '../../../core/src/contracts/helper-app.ts';

/**
 * What the helper's preload gives its window (`window.logseqAiHelper`), and the IPC channels behind it. The
 * window gets no Node, no file access and no other IPC: the main process checks every sender.
 */

export const HELPER_API_NAME = 'logseqAiHelper';

export const HELPER_CHANNEL = {
  config: 'logseq-ai-helper:config',
  pin: 'logseq-ai-helper:pin',
  hide: 'logseq-ai-helper:hide',
  openExternal: 'logseq-ai-helper:open-external',
  openLogseq: 'logseq-ai-helper:open-logseq',
  checks: 'logseq-ai-helper:checks',
  openSelfCheck: 'logseq-ai-helper:open-self-check',
  shown: 'logseq-ai-helper:shown',
} as const;

/** How the window reaches the Bridge: the helper's own token, which reaches only its chats. */
export type HelperWindowConfig = { bridgeUrl: string; token: string | null; platform: string };

/** What the self-check page shows besides what it measures itself. */
export type HelperChecks = {
  shortcut: ShortcutState;
  shortcutText: string;
  shortcutProblem: string | null;
  /** macOS and Windows: granted, denied, restricted, not-determined; on Linux: unknown. */
  microphone: string;
  bridgeConnected: boolean;
  electronVersion: string;
};

export type HelperWindowApi = {
  config: () => Promise<HelperWindowConfig>;
  pin: (pinned: boolean) => void;
  hide: () => void;
  /** http(s) links only, in the default browser. */
  openExternal: (url: string) => void;
  openLogseq: () => void;
  checks: () => Promise<HelperChecks>;
  openSelfCheck: () => void;
  /** The window was shown (by the shortcut, the tray or Logseq). */
  onShown: (listener: () => void) => void;
};
