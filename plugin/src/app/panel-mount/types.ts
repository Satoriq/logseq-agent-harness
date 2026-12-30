import type { ActivityDefaults } from '../../chat/chat-view/activity-disclosure.ts';
import type { PanelSide } from '../../contracts/plugin-contracts';
import type { FloatingPanel } from '../../panel/floating-panel/index.ts';

export type Mount = {
  floating: FloatingPanel;
  root: HTMLElement;
  setSide: (side: PanelSide, size: number) => void;
  setVisible: (visible: boolean) => void;
  destroy: () => void;
};

export type PanelMountOptions = {
  overlay?: boolean;
  activityDefaults?: () => ActivityDefaults;
  savedFloat?: string;
  saveFloat?: (value: string) => void;
  side: PanelSide;
  size: number;
  onResize: (size: number) => void;
};
