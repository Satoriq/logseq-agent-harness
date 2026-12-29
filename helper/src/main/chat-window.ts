import { app, BrowserWindow, nativeTheme, screen } from 'electron';
import {
  fitPanel,
  MIN_PANEL_HEIGHT_PX,
  MIN_PANEL_WIDTH_PX,
} from '../../../plugin/src/panel/floating-panel/geometry.ts';
import type { Bounds } from '../../../plugin/src/panel/floating-panel/geometry.ts';
import { HELPER_OPACITY } from '../../../core/src/contracts/helper-app.ts';
import { HELPER_CHANNEL } from '../shared/helper-api.ts';
import { readWindowBounds, saveWindowBounds } from './helper-files.ts';
import { CHAT_WINDOW, HELPER_NAME, RENDERER } from './helper-main-constants.ts';
import { guardContents } from './window-security.ts';

export type ChatWindowOptions = { preload: string };

/** Where the window goes: its last place, fitted onto the screen it was on (or the main one now). */
async function startBounds(): Promise<Bounds> {
  const saved = await readWindowBounds();
  const display = saved ? screen.getDisplayMatching(saved) : screen.getPrimaryDisplay();
  return fitPanel(display.workArea, saved);
}

/**
 * The chat window: no frame (the panel's head is its title bar), above other apps, on every desktop and over
 * full-screen apps where the system allows it. Closing it only hides it; the tray quits the app.
 */
export class ChatWindow {
  readonly #options: ChatWindowOptions;
  #window: BrowserWindow | null = null;
  #onTop = true;
  #idleOpacity = 1;
  #saveTimer: ReturnType<typeof setTimeout> | undefined;
  #quitting = false;
  /** The combination opened the window, so its last step hides it. */
  #openedByCombination = false;

  constructor(options: ChatWindowOptions) {
    this.#options = options;
    // Every quit (the tray, a signal from the uninstaller, logging out) closes the window first; hiding it
    // instead would cancel the quit, so from here on closing really closes.
    app.on('before-quit', () => {
      this.#quitting = true;
    });
  }

  get isOpen(): boolean {
    return this.#window !== null && !this.#window.isDestroyed();
  }

  async show(): Promise<void> {
    const window = await this.#ensure();
    if (!window.isVisible()) this.#openedByCombination = false;

    window.show();
    window.focus();
    window.webContents.send(HELPER_CHANNEL.shown);
  }

  /** The voice shortcut: the window comes to the front, and its page turns the mic on or off. */
  async toggleVoice(): Promise<void> {
    await this.show();
    this.#window?.webContents.send(HELPER_CHANNEL.voice);
  }

  /** The main shortcut with the combination on: opens the window, or has its page do the next step. */
  async continueCombination(): Promise<void> {
    const window = this.#window;

    if (!window || window.isDestroyed() || !window.isVisible()) {
      await this.show();
      this.#openedByCombination = true;
      return;
    }

    if (!window.isFocused()) {
      window.show();
      window.focus();
    }

    window.webContents.send(HELPER_CHANNEL.combination, this.#openedByCombination);
  }

  hide(): void {
    if (this.#window?.isVisible()) this.#window.hide();
  }

  async toggle(): Promise<void> {
    const window = this.#window;
    if (window && !window.isDestroyed() && window.isVisible() && window.isFocused()) this.hide();
    else await this.show();
  }

  /** From the window menu or Logseq: above other apps and on every desktop, or a normal window. */
  setAlwaysOnTop(onTop: boolean): void {
    this.#onTop = onTop;
    if (this.#window && !this.#window.isDestroyed()) this.#placeAbove(this.#window);
  }

  setIdleOpacity(percent: number): void {
    this.#idleOpacity = percent / HELPER_OPACITY.max;
    if (this.isOpen && !this.#window?.isFocused()) this.#window?.setOpacity(this.#idleOpacity);
  }

  /** A new token: the page asks for its configuration again. */
  reload(): void {
    if (this.isOpen) this.#window?.webContents.reload();
  }

  /** Quitting the app closes the window instead of hiding it. */
  close(): void {
    this.#quitting = true;
    this.#saveBounds();
    this.#window?.destroy();
    this.#window = null;
  }

  async #ensure(): Promise<BrowserWindow> {
    if (this.#window && !this.#window.isDestroyed()) return this.#window;

    const window = new BrowserWindow({
      ...(await startBounds()),
      minWidth: MIN_PANEL_WIDTH_PX,
      minHeight: MIN_PANEL_HEIGHT_PX,
      show: false,
      frame: false,
      resizable: true,
      alwaysOnTop: this.#onTop,
      skipTaskbar: true,
      fullscreenable: false,
      maximizable: false,
      title: HELPER_NAME,
      backgroundColor: nativeTheme.shouldUseDarkColors ? CHAT_WINDOW.darkBackground : CHAT_WINDOW.lightBackground,
      webPreferences: {
        preload: this.#options.preload,
        contextIsolation: true,
        sandbox: true,
        nodeIntegration: false,
        webSecurity: true,
        spellcheck: true,
        // Replies keep streaming while the window is hidden.
        backgroundThrottling: false,
      },
    });
    this.#window = window;
    this.#placeAbove(window);
    this.#bind(window);
    guardContents(window.webContents);
    await window.loadURL(RENDERER.index);
    return window;
  }

  #placeAbove(window: BrowserWindow): void {
    window.setAlwaysOnTop(this.#onTop, 'floating');

    // Windows has one desktop per screen and no full-screen spaces.
    if (process.platform !== 'win32') {
      window.setVisibleOnAllWorkspaces(this.#onTop, { visibleOnFullScreen: this.#onTop });
    }
  }

  #bind(window: BrowserWindow): void {
    window.on('focus', () => window.setOpacity(1));
    window.on('blur', () => window.setOpacity(this.#idleOpacity));
    window.on('show', () => this.#placeAbove(window));
    // Not `moved` and `resized`: Linux has neither. The timer waits for the last of these.
    window.on('move', () => this.#scheduleSave());
    window.on('resize', () => this.#scheduleSave());
    window.on('close', (event) => {
      if (this.#quitting) return;

      event.preventDefault();
      this.#saveBounds();
      window.hide();
    });
    window.on('closed', () => {
      if (this.#window === window) this.#window = null;
    });
  }

  #scheduleSave(): void {
    clearTimeout(this.#saveTimer);
    this.#saveTimer = setTimeout(() => this.#saveBounds(), CHAT_WINDOW.saveDelayMs);
  }

  #saveBounds(): void {
    const window = this.#window;
    if (window && !window.isDestroyed()) void saveWindowBounds(window.getBounds());
  }
}
