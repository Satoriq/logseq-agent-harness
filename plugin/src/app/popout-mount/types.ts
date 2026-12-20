import type { ActivityDefaults } from '../../chat/chat-view/activity-disclosure.ts';

export type PopoutMountOptions = {
  /** Logseq's window: only its `window.open` makes a real window. */
  opener: Window;
  /** The panel's CSS, which `logseq.provideStyle` puts only into Logseq's page. */
  style: string;
  /** The pop-out folds tool steps like the floating chat does. */
  activityDefaults: () => ActivityDefaults;
  /** JSON bounds from the plugin's settings. */
  savedBounds?: string;
  saveBounds: (value: string) => void;
  /** The user closed the window. Not called when the plugin closes it. */
  onClosed: () => void;
};
