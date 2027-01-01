import { PANEL_VERSION } from '../../metadata/panel-version.ts';
import { log } from '../../shared/logger.ts';
import { currentSettings } from '../logseq-host.ts';
import { mountPanel } from '../panel-mount/index.ts';
import { panelSideFromSettings, panelSizeFromSettings } from '../plugin-shell-settings/index.ts';
import { deletePlugin } from './delete-plugin.ts';
import { askForTerms, isTermsAccepted } from './index.ts';
import { TERMS_NOTICE_DIALOG } from './terms-notice-constants.ts';
import type { TermsStorage } from './types.ts';

const UNKNOWN_VERSION = 'unknown';
const { text: TEXT } = TERMS_NOTICE_DIALOG;

const settingsBackup: TermsStorage = {
  hasItem: () => Promise.resolve(typeof logseq.settings?.termsAcceptanceRecord === 'string'),
  getItem: () => Promise.resolve(logseq.settings?.termsAcceptanceRecord),
  setItem: (_, value) => {
    logseq.updateSettings({ termsAcceptanceRecord: value });
    return Promise.resolve();
  },
};

async function logseqEnvironment() {
  const baseInfo = logseq.baseInfo as { version?: unknown } | undefined;
  const logseqVersion: unknown = await logseq.App.getInfo('version').catch(() => null);
  return {
    pluginVersion: typeof baseInfo?.version === 'string' ? baseInfo.version : UNKNOWN_VERSION,
    panelVersion: PANEL_VERSION,
    logseqVersion: typeof logseqVersion === 'string' ? logseqVersion : null,
    platform: navigator.platform,
  };
}

async function deleteFromLogseq(): Promise<void> {
  const isDeleted = await deletePlugin(globalThis.parent, logseq.baseInfo.id).catch((error: unknown) => {
    log.warn('could not delete the plugin', error);
    return false;
  });
  if (!isDeleted) void logseq.UI.showMsg(TEXT.removeFailed, 'warning');
}

export function hasAcceptedTerms(): Promise<boolean> {
  return isTermsAccepted(logseq.FileStorage, settingsBackup);
}

/**
 * Waits until the terms are accepted. Nothing else of the plugin may start before this resolves. The dialog stands
 * where the panel will be, so Logseq itself stays usable. `onUnload` is told how to take it away again.
 */
export async function waitForAcceptedTerms(doc: Document, onUnload: (stop: () => void) => void): Promise<void> {
  if (await hasAcceptedTerms()) return;

  const settings = currentSettings();
  const mount = mountPanel(doc, {
    overlay: true,
    side: panelSideFromSettings(settings),
    size: panelSizeFromSettings(settings),
    onResize: () => undefined,
  });
  onUnload(() => mount.destroy());

  await askForTerms({
    doc,
    host: mount.root,
    checkOnFocus: hasAcceptedTerms,
    storage: logseq.FileStorage,
    backup: settingsBackup,
    openLink: (url) => void logseq.App.openExternalLink(url),
    environment: logseqEnvironment,
    onDelete: () => void deleteFromLogseq(),
    onSaveFailed: () => void logseq.UI.showMsg(TEXT.saveFailed, 'error'),
  });
  mount.destroy();
}
