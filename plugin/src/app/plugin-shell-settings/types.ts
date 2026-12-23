import type { StoredPrefs } from '../../settings/persisted-preferences/index';
import type { GlobalSettings } from '../../settings/plugin-settings-schema/index';

export type PluginSettings = {
  bridgeUrl?: string;
  bridgeToken?: string;
  panelSide?: string;
  panelSize?: number;
  floatingPanel?: string;
  /** JSON bounds of the pop-out window, in screen pixels. */
  popoutWindow?: string;
  panelOpen?: boolean;
  /** Graphs where the page "AI skills" was made already. */
  skillsPageGraphs?: string[];
} & StoredPrefs &
  GlobalSettings;
