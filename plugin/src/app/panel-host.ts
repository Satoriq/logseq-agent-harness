import type { CarriedDraft } from '../panel/panel-shell/carried-drafts.ts';
import { recordWarning } from '../shared/warning-log/index.ts';
import { errorMessage } from '../../../core/src/shared/errors.ts';
import type { FloatingPanel } from '../panel/floating-panel/index.ts';
import { Panel } from '../panel/panel-shell/index.ts';
import type { PanelWindowMove } from '../panel/panel-shell/panel-head.ts';
import type { PanelDeps } from '../panel/panel-shell/types.ts';
import css from '../styles/panel-theme.ts';
import { logseqEditor } from './logseq-editor-port.ts';
import { currentSettings } from './logseq-host.ts';
import { mountPanel } from './panel-mount/index.ts';
import type { Mount } from './panel-mount/index.ts';
import { PANEL_MOUNT_CLASS } from './panel-mount/panel-mount-constants.ts';
import { openPopoutMount } from './popout-mount/index.ts';
import type { PopoutMount } from './popout-mount/index.ts';
import { POPOUT_TEXT } from './popout-mount/popout-mount-constants.ts';
import { LOCAL_CHAT_MESSAGE } from './plugin-entry-constants.ts';
import { panelSideFromSettings, panelSizeFromSettings } from './plugin-shell-settings/index.ts';

/** What the host gives each panel itself, because it depends on where the panel is. */
type HostDependency = 'doc' | 'onClose' | 'windowMove' | 'drafts';

type PanelHostOptions = {
  /** Logseq's page. Its window opens the pop-out. */
  doc: Document;
  /** What a new panel needs, read when it is made: a new URL or token means a new Orchestrator client. */
  dependencies: () => Omit<PanelDeps, HostDependency>;
  onCreated: (panel: Panel) => void;
  /**
   * The panel is about to open here, so the Orchestrator comes to this window first: for the user's click, at start and for
   * an approval card. Not called when an open panel is only built again.
   */
  onOpenHere: () => Promise<void>;
};

/** Where a panel lives: Logseq's page, or the pop-out window (which has no floating). */
type PanelSurface = { root: HTMLElement; floating: FloatingPanel | null };

/**
 * The panel inside Logseq's page, made when first opened, then shown and hidden; or in its own window.
 * Moving between the two makes a new panel in the other document, and the unsent messages go along.
 */
export class PanelHost {
  readonly #options: PanelHostOptions;
  #mount: Mount | null = null;
  #popout: PopoutMount | null = null;
  #panel: Panel | null = null;
  /** Unsent messages of the last panel, for the next one. */
  #drafts: ReadonlyMap<string, CarriedDraft> = new Map();

  constructor(options: PanelHostOptions) {
    this.#options = options;
  }

  get panel(): Panel | null {
    return this.#panel;
  }

  /** The pages the panel can be on: the pop-out window's first while it is open, then Logseq's. */
  get documents(): readonly Document[] {
    return this.#popout ? [this.#popout.root.ownerDocument, this.#options.doc] : [this.#options.doc];
  }

  /** Opens the panel and brings the Orchestrator to this window. */
  async openHere(): Promise<Panel> {
    await this.#options.onOpenHere();
    return this.open();
  }

  /** Leaves the Orchestrator where it is. A panel that is built again must not take it back from another window. */
  async open(): Promise<Panel> {
    if (this.#popout) {
      this.#popout.focus();
      return this.#panel ?? this.#create(this.#popout);
    }

    const mount = this.#getOrCreateMount();
    mount.setVisible(true);
    const panel = this.#panel ?? (await this.#create(mount));
    logseq.updateSettings({ panelOpen: true });
    return panel;
  }

  close(): void {
    this.#closePopout();
    this.#mount?.setVisible(false);
    logseq.updateSettings({ panelOpen: false });
  }

  /** The pop-out stays above other apps, so the shortcut brings it forward instead of closing it. */
  async toggle(): Promise<void> {
    const isShownInPage = this.#mount !== null && !this.#mount.root.classList.contains(PANEL_MOUNT_CLASS.hidden);
    if (isShownInPage) this.close();
    else (await this.openHere()).focus();
  }

  /** Moves the chat into its own window, above other apps. */
  async popOut(): Promise<void> {
    if (this.#popout) {
      this.#popout.focus();
      return;
    }

    const popout = this.#openPopout();
    if (!popout) return;

    this.#releasePanel();
    this.#mount?.setVisible(false);
    this.#popout = popout;
    (await this.#create(popout)).focus();
  }

  /** Back into Logseq's page, docked or floating as it was. Also runs when the window is closed. */
  async popIn(): Promise<void> {
    this.#closePopout();
    (await this.open()).focus();
  }

  async pin(blocks: { uuid: string; title: string }[]): Promise<void> {
    const panel = await this.openHere();
    panel.pinBlocks(blocks);
    panel.focus();
  }

  /** Where a dialog about a note goes: over the panel, which is opened for it. */
  async dialogRoot(): Promise<HTMLElement> {
    await this.openHere();
    const root = this.#popout?.root ?? this.#mount?.root;
    if (!root) throw new Error(LOCAL_CHAT_MESSAGE.notReady);

    return root;
  }

  /** Opens another native DB chat tab. */
  async openLocalChat(): Promise<void> {
    try {
      const panel = await this.openHere();
      await panel.openPluginEngineChat();
      panel.focus();
    } catch (error) {
      const reason = errorMessage(error, LOCAL_CHAT_MESSAGE.notReady);
      recordWarning(reason, { source: 'local-chat' });
      await logseq.UI.showMsg(LOCAL_CHAT_MESSAGE.failed(reason), 'warning');
    }
  }

  async followRoute(): Promise<void> {
    this.#panel?.setCurrentPage(await logseqEditor.currentPage().catch(() => null));
  }

  /** Moves the panel as the settings say; its chats stay as they are. */
  place(): void {
    this.#mount?.setSide(panelSideFromSettings(currentSettings()), panelSizeFromSettings(currentSettings()));
    this.#popout?.updateActivityDefault();
  }

  /** Starts over for a new connection. `reconnect` runs while there is no panel. A pop-out stays open. */
  async rebuild(reconnect: () => void): Promise<void> {
    const popout = this.#popout;

    if (popout) {
      this.#releasePanel();
      reconnect();
      await this.#create(popout);
      return;
    }

    const wasOpen = this.#mount !== null && currentSettings().panelOpen !== false;
    this.destroy();
    reconnect();
    if (wasOpen) await this.open();
  }

  destroy(): void {
    this.#closePopout();
    this.#releasePanel();
    this.#mount?.destroy();
    this.#mount = null;
  }

  #getOrCreateMount(): Mount {
    this.#mount ??= mountPanel(this.#options.doc, {
      side: panelSideFromSettings(currentSettings()),
      size: panelSizeFromSettings(currentSettings()),
      activityDefaults: currentSettings,
      savedFloat: currentSettings().floatingPanel,
      saveFloat: (floatingPanel) => logseq.updateSettings({ floatingPanel }),
      onResize: (panelSize) => logseq.updateSettings({ panelSize }),
    });
    return this.#mount;
  }

  /** Null, with a message, when Logseq or Electron refused the window. */
  #openPopout(): PopoutMount | null {
    const opener = this.#options.doc.defaultView;
    const popout = opener ? this.#tryOpenPopout(opener) : null;
    if (!popout) void logseq.UI.showMsg(POPOUT_TEXT.openFailed, 'warning');

    return popout;
  }

  #tryOpenPopout(opener: Window): PopoutMount | null {
    try {
      return openPopoutMount({
        opener,
        style: css,
        activityDefaults: currentSettings,
        savedBounds: currentSettings().popoutWindow,
        saveBounds: (popoutWindow) => logseq.updateSettings({ popoutWindow }),
        onClosed: () => void this.popIn(),
      });
    } catch (error) {
      // Electron throws while a window of the same name is still closing.
      recordWarning(errorMessage(error, POPOUT_TEXT.openFailed), { source: 'popout' });
      return null;
    }
  }

  #closePopout(): void {
    if (!this.#popout) return;

    this.#releasePanel();
    this.#popout.destroy();
    this.#popout = null;
  }

  /** Keeps the panel's unsent messages for the next one, then takes it down. */
  #releasePanel(): void {
    if (!this.#panel) return;

    this.#drafts = this.#panel.drafts();
    this.#panel.destroy();
    this.#panel = null;
  }

  #windowMove(surface: PanelSurface): PanelWindowMove {
    return surface === this.#popout
      ? { action: 'popIn', onClick: () => void this.popIn() }
      : { action: 'popOut', onClick: () => void this.popOut() };
  }

  async #create(surface: PanelSurface): Promise<Panel> {
    const drafts = this.#drafts;
    this.#drafts = new Map();
    const panel = new Panel(surface, {
      ...this.#options.dependencies(),
      doc: surface.root.ownerDocument,
      drafts,
      windowMove: this.#windowMove(surface),
      onClose: () => this.close(),
    });
    this.#panel = panel;
    panel.setCurrentPage(await logseqEditor.currentPage().catch(() => null));
    void panel.start();
    this.#options.onCreated(panel);
    return panel;
  }
}
