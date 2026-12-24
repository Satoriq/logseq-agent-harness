import type { Draft } from '../../chat/chat-view/composer.ts';
import type { ViewServices } from '../../chat/chat-view/types.ts';
import type { PanelHeadControls, PanelWindowMove } from './panel-head.ts';
import type { Zone } from '../../workspace/tab-layout/index';

/** Services shared by all tabs. The panel picks the active engine per tab. */
export type PanelDeps = Pick<
  ViewServices,
  | 'doc'
  | 'bridge'
  | 'bridgeSetup'
  | 'bridgeControls'
  | 'bridgeProbe'
  | 'editor'
  | 'prefs'
  | 'pluginEngine'
  | 'searchNotes'
  | 'prepareSearch'
  | 'showsGraph'
  | 'dictation'
  | 'krakenSettings'
  | 'skills'
  | 'mcpServers'
  | 'projects'
> & {
  onClose: () => void;
  /** Moves the chat into its own window or back into Logseq. Set by the host. */
  windowMove?: PanelWindowMove;
  /** Shows the chat in the Logseq AI app, when it is installed. */
  appMove?: PanelWindowMove;
  /** Controls a host adds before the window buttons, such as the Logseq AI app's window menu. */
  headControls?: PanelHeadControls;
  /** Unsent messages of the panel this one replaces, by tab id. */
  drafts?: ReadonlyMap<string, Draft>;
  archivePreference?: { read(): string | undefined; save(value: boolean): void };
};

export type Drop = { groupId: string; zone: Zone; index?: number; rect: DOMRect };
