import { app, ipcMain, shell, systemPreferences } from 'electron';
import type { IpcMainEvent, Tray } from 'electron';
import type {
  HelperEvent,
  HelperLocation,
  HelperReport,
  HelperSettings,
} from '../../../core/src/contracts/helper-app.ts';
import { acceptTerms, hasAcceptedTerms } from './helper-terms.ts';
import { HELPER_CHANNEL } from '../shared/helper-api.ts';
import type { HelperChecks, HelperWindowConfig } from '../shared/helper-api.ts';
import { OrchestratorLink } from './orchestrator-link.ts';
import { ChatWindow } from './chat-window.ts';
import { registerShortcuts } from './global-shortcut.ts';
import { readSettings, readToken } from './helper-files.ts';
import { LOGSEQ_URL } from './helper-main-constants.ts';
import { SelfCheckWindow } from './self-check-window.ts';
import { createTray } from './tray-icon.ts';
import { isOwnSender, openWebLink } from './window-security.ts';

export type HelperAppOptions = { location: HelperLocation; preload: string };

const IS_MAC = process.platform === 'darwin';
/** Linux has no permission to ask about: Electron offers the call on macOS and Windows only. */
const HAS_MICROPHONE_PERMISSION = IS_MAC || process.platform === 'win32';

/** What runs while the app runs: the chat window, the tray icon, the shortcuts and the line to the Orchestrator. */
export class HelperApp {
  readonly #location: HelperLocation;
  readonly #chat: ChatWindow;
  readonly #selfCheck: SelfCheckWindow;
  readonly #link: OrchestratorLink;
  #tray: Tray | null = null;
  #settings: HelperSettings | null = null;
  #report: HelperReport = { shortcut: 'none' };
  /** The token the window was given; a renewed one reloads it. */
  #windowToken: string | null = null;

  constructor({ location, preload }: HelperAppOptions) {
    this.#location = location;
    this.#chat = new ChatWindow({ preload });
    this.#selfCheck = new SelfCheckWindow({ preload });
    this.#link = new OrchestratorLink({
      location,
      onEvent: (event) => void this.#onEvent(event),
      onConnection: (connected, token) => this.#onConnection(connected, token),
    });
  }

  async start(action: 'toggle' | 'show' | 'none'): Promise<void> {
    this.#serveWindow();
    this.#tray = createTray(IS_MAC, {
      toggle: () => void this.#chat.toggle(),
      openLogseq: () => void shell.openExternal(LOGSEQ_URL),
      selfCheck: () => void this.#selfCheck.show(),
      quit: () => void this.quit(true),
    });
    await this.#applySettings(await readSettings(this.#location));
    this.#link.start();
    await this.handle(action);
  }

  async handle(action: 'toggle' | 'show' | 'none'): Promise<void> {
    if (action === 'toggle') await this.#chat.toggle();
    else if (action === 'show') await this.#chat.show();
  }

  /** `byUser`: the Orchestrator keeps it stopped instead of starting it again. */
  async quit(byUser: boolean): Promise<void> {
    if (byUser) await this.#link.report({ ...this.#report, quitting: true });

    this.#link.stop();
    this.#chat.close();
    this.#selfCheck.close();
    this.#tray?.destroy();
    app.quit();
  }

  async #onEvent(event: HelperEvent): Promise<void> {
    if (event.type === 'toggle') await this.#chat.toggle();
    else if (event.type === 'show') await this.#chat.show();
    else if (event.type === 'quit') await this.quit(false);
    else await this.#applySettings(event.settings);
  }

  #onConnection(connected: boolean, token: string | null): void {
    if (!connected) return;

    void this.#link.report(this.#report);
    // The panel renewed the token: the window asks for it again.
    if (this.#windowToken !== null && token !== this.#windowToken) this.#chat.reload();
  }

  async #applySettings(settings: HelperSettings): Promise<void> {
    const previous = this.#settings;
    this.#settings = settings;
    this.#chat.setAlwaysOnTop(settings.alwaysOnTop !== false);
    this.#chat.setIdleOpacity(settings.idleOpacity);
    if (previous?.shortcut === settings.shortcut && previous.voiceShortcut === settings.voiceShortcut) return;

    this.#report = registerShortcuts(settings, {
      toggle: () => void this.#pressShortcut(),
      voice: () => void this.#chat.toggleVoice(),
    });
    await this.#link.report(this.#report);
  }

  /** Reads the setting at each press, so switching it needs no new registration. */
  #pressShortcut(): Promise<void> {
    return this.#settings?.shortcutCombination === true ? this.#chat.continueCombination() : this.#chat.toggle();
  }

  /** The window's few requests, each from the helper's own pages only. */
  #serveWindow(): void {
    const own =
      <T>(answer: () => T) =>
      (event: IpcMainEvent) =>
        isOwnSender(event) ? answer() : null;
    ipcMain.handle(HELPER_CHANNEL.hasAcceptedTerms, own(hasAcceptedTerms));
    ipcMain.handle(HELPER_CHANNEL.acceptTerms, own(acceptTerms));
    ipcMain.handle(
      HELPER_CHANNEL.config,
      own(() => this.#windowConfig()),
    );
    ipcMain.handle(
      HELPER_CHANNEL.checks,
      own(() => this.#checks()),
    );
    ipcMain.on(
      HELPER_CHANNEL.hide,
      own(() => this.#chat.hide()),
    );
    ipcMain.on(
      HELPER_CHANNEL.openLogseq,
      own(() => void shell.openExternal(LOGSEQ_URL)),
    );
    ipcMain.on(
      HELPER_CHANNEL.openSelfCheck,
      own(() => void this.#selfCheck.show()),
    );
    ipcMain.on(HELPER_CHANNEL.pin, (event, pinned) => {
      if (isOwnSender(event) && typeof pinned === 'boolean') this.#chat.setAlwaysOnTop(pinned);
    });
    ipcMain.on(HELPER_CHANNEL.openExternal, (event, url) => {
      if (isOwnSender(event)) openWebLink(url);
    });
  }

  async #windowConfig(): Promise<HelperWindowConfig> {
    const token = await readToken(this.#location);
    this.#windowToken = token;
    return { orchestratorUrl: this.#location.orchestratorUrl, token, platform: process.platform };
  }

  #checks(): HelperChecks {
    return {
      shortcut: this.#report.shortcut,
      shortcutText: this.#settings?.shortcut ?? '',
      shortcutProblem: this.#report.shortcutProblem ?? null,
      voiceShortcut: this.#report.voiceShortcut ?? 'none',
      voiceShortcutText: this.#settings?.voiceShortcut ?? '',
      voiceShortcutProblem: this.#report.voiceShortcutProblem ?? null,
      microphone: HAS_MICROPHONE_PERMISSION ? systemPreferences.getMediaAccessStatus('microphone') : 'unknown',
      orchestratorConnected: this.#link.connected,
      electronVersion: process.versions.electron ?? '',
    };
  }
}
