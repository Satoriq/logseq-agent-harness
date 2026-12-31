import { BrowserWindow } from 'electron';
import { HELPER_NAME, RENDERER, SELF_CHECK_WINDOW } from './helper-main-constants.ts';
import { guardContents } from './window-security.ts';

/** A normal window with the checks: microphone, WebGPU, the shortcut and the Orchestrator. */
export class SelfCheckWindow {
  readonly #preload: string;
  #window: BrowserWindow | null = null;

  constructor({ preload }: { preload: string }) {
    this.#preload = preload;
  }

  async show(): Promise<void> {
    if (this.#window && !this.#window.isDestroyed()) {
      this.#window.show();
      this.#window.focus();
      return;
    }

    const window = new BrowserWindow({
      ...SELF_CHECK_WINDOW,
      title: `${HELPER_NAME}: self-check`,
      alwaysOnTop: true,
      fullscreenable: false,
      webPreferences: { preload: this.#preload, contextIsolation: true, sandbox: true, nodeIntegration: false },
    });
    this.#window = window;
    window.on('closed', () => {
      if (this.#window === window) this.#window = null;
    });
    guardContents(window.webContents);
    await window.loadURL(RENDERER.selfCheck);
    window.show();
  }

  close(): void {
    this.#window?.destroy();
    this.#window = null;
  }
}
