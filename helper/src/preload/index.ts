import { contextBridge, ipcRenderer } from 'electron';
import { HELPER_API_NAME, HELPER_CHANNEL } from '../shared/helper-api.ts';
import type { HelperChecks, HelperWindowApi, HelperWindowConfig } from '../shared/helper-api.ts';

/**
 * The window's only way out of its page: a few fixed requests to the main process. No IPC channel is passed
 * through, and nothing from Node or Electron reaches the page.
 */
const api: HelperWindowApi = {
  hasAcceptedTerms: () => ipcRenderer.invoke(HELPER_CHANNEL.hasAcceptedTerms) as Promise<boolean>,
  acceptTerms: () => ipcRenderer.invoke(HELPER_CHANNEL.acceptTerms) as Promise<void>,
  config: () => ipcRenderer.invoke(HELPER_CHANNEL.config) as Promise<HelperWindowConfig>,
  pin: (pinned) => ipcRenderer.send(HELPER_CHANNEL.pin, pinned),
  hide: () => ipcRenderer.send(HELPER_CHANNEL.hide),
  openExternal: (url) => ipcRenderer.send(HELPER_CHANNEL.openExternal, String(url)),
  openLogseq: () => ipcRenderer.send(HELPER_CHANNEL.openLogseq),
  checks: () => ipcRenderer.invoke(HELPER_CHANNEL.checks) as Promise<HelperChecks>,
  openSelfCheck: () => ipcRenderer.send(HELPER_CHANNEL.openSelfCheck),
  onShown: (listener) => {
    ipcRenderer.on(HELPER_CHANNEL.shown, () => listener());
  },
  onVoice: (listener) => {
    ipcRenderer.on(HELPER_CHANNEL.voice, () => listener());
  },
  onCombination: (listener) => {
    ipcRenderer.on(HELPER_CHANNEL.combination, (_event, wasHidden) => listener({ wasHidden: wasHidden === true }));
  },
};

contextBridge.exposeInMainWorld(HELPER_API_NAME, api);
