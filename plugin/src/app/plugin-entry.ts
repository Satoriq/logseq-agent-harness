import { onContentLimit, onChatNotification } from '../chat/chat-view/limit-popup.ts';
import { ErrorReports, startErrorReports, watchUncaughtErrors } from '../shared/error-reports/index.ts';
import { contextBlocks, isContextShortcut } from './context-blocks.ts';
import { currentOrchestratorClient, useOrchestratorHere } from './logseq-host.ts';
import { startWarningLog, WarningLog } from '../shared/warning-log/index.ts';
import '@logseq/libs';
import { log } from '../shared/logger.ts';
import css from '../styles/panel-theme.ts';
import { forgetBlock } from './forget-block.ts';
import { blockTitle } from './logseq-entity-utils.ts';
import { PluginApp } from './plugin-app.ts';
import {
  CHAT_NOTIFICATION_OPTIONS,
  limitReport,
  ASK_TEXT,
  PALETTE_COMMAND,
  PANEL_STYLE_KEY,
  TOOLBAR_BUTTON,
} from './plugin-entry-constants.ts';
import { pluginSettingsSchema } from './plugin-shell-settings/index.ts';
import type { PluginSettings } from './plugin-shell-settings/index.ts';
import { waitForAcceptedTerms } from './terms-notice/logseq-terms-gate.ts';

/** Plugin entry: settings, toolbar button, commands, and the panel inside Logseq's DOM. */

async function pinSelectedBlocks(app: PluginApp): Promise<void> {
  const blocks = (await logseq.Editor.getSelectedBlocks()) ?? [];
  await app.panel.pin(blocks.map((block) => ({ uuid: block.uuid, title: blockTitle(block) })));
}

async function pinCurrent(app: PluginApp, hovered: string | null): Promise<void> {
  const blocks = await contextBlocks(logseq.Editor, hovered);
  if (blocks.length) await app.panel.pin(blocks.map((block) => ({ uuid: block.uuid, title: blockTitle(block) })));
}

function registerCommands(app: PluginApp): void {
  const pasteBlock = (event: KeyboardEvent): void => {
    if (!isContextShortcut(event)) return;

    const doc = parent.document;
    const hovered =
      Array.from(doc.querySelectorAll('.ls-block[blockid]:hover')).at(-1)?.getAttribute('blockid') ?? null;

    if (
      !hovered &&
      !doc.querySelector(
        '.ls-block .editor-wrapper, .ls-block textarea:focus, .ls-block:focus-within, .ls-block.selected, .ls-block.selected-block, .ls-block[aria-selected=true]',
      )
    ) {
      return;
    }

    event.preventDefault();
    event.stopImmediatePropagation();

    if (!event.repeat) {
      void pinCurrent(app, hovered).catch(() => logseq.UI.showMsg('Could not add the block to context.', 'warning'));
    }
  };

  parent.document.addEventListener('keydown', pasteBlock, true);
  logseq.beforeunload(() => {
    parent.document.removeEventListener('keydown', pasteBlock, true);
    return Promise.resolve();
  });
  logseq.provideModel({ lsaiToggle: () => void app.panel.toggle() });
  logseq.App.registerUIItem('toolbar', TOOLBAR_BUTTON);
  logseq.App.registerCommandPalette(PALETTE_COMMAND.togglePanel, () => void app.panel.toggle());
  logseq.App.registerCommandPalette(PALETTE_COMMAND.checkGpu, () => void app.checkGpu());
  logseq.App.registerCommandPalette(PALETTE_COMMAND.newLocalChat, () => void app.panel.openLocalChat());
  logseq.App.registerCommandPalette(PALETTE_COMMAND.buildNoteIndex, () => void app.buildNoteIndex());
  logseq.App.registerCommandPalette(PALETTE_COMMAND.askSelection, () => void pinSelectedBlocks(app));
  logseq.App.registerCommandPalette(PALETTE_COMMAND.useOrchestratorHere, () => void useOrchestratorHere());
  logseq.Editor.registerBlockContextMenuItem(ASK_TEXT.blockMenu, async ({ uuid }) => {
    const block = await logseq.Editor.getBlock(uuid);
    await app.panel.pin([{ uuid, title: blockTitle(block) }]);
  });
  logseq.Editor.registerBlockContextMenuItem(ASK_TEXT.forgetMenu, ({ uuid }) => forgetBlock(app.panel, uuid));
  logseq.Editor.registerSlashCommand(ASK_TEXT.slashCommand, async ({ uuid }) => {
    const block = await logseq.Editor.getBlock(uuid);
    await logseq.Editor.exitEditingMode();
    await app.panel.pin([{ uuid, title: blockTitle(block) }]);
  });
}

function followLogseq(app: PluginApp, warnings: WarningLog): void {
  logseq.DB.onChanged(({ blocks }) => app.blocksChanged(blocks));
  logseq.App.onCurrentGraphChanged(() => app.graphChanged());
  logseq.App.onRouteChanged(() => void app.panel.followRoute());
  logseq.onSettingsChanged((updated: PluginSettings, previous: PluginSettings) =>
    app.settingsChanged(updated, previous),
  );
  logseq.beforeunload(() => {
    app.stop();
    logseq.provideStyle({ key: PANEL_STYLE_KEY, style: '' });
    return warnings.flush();
  });
}

export async function main(): Promise<void> {
  startErrorReports(new ErrorReports(() => currentOrchestratorClient()?.errorLog ?? null));
  watchUncaughtErrors(globalThis);
  const warnings = new WarningLog(logseq.FileStorage, () => {
    void logseq.UI.showMsg('Could not write warnings.jsonl. Check plugin storage and disk space.', 'error');
  });
  const plugin = 'version' in logseq && typeof logseq.version === 'string' ? logseq.version : undefined;
  let host: string | undefined;
  startWarningLog(warnings, () => ({ settings: logseq.settings ?? {}, plugin, host }));
  void logseq.App.getInfo('version')
    .then((value: unknown) => {
      if (typeof value === 'string') host = value;
    })
    .catch(() => undefined);
  logseq.provideStyle({ key: PANEL_STYLE_KEY, style: css });
  // Logseq's page (the plugin iframe itself stays hidden). Nothing below may run before the terms are accepted.
  await waitForAcceptedTerms(parent.document, (stop) =>
    logseq.beforeunload(() => {
      stop();
      logseq.provideStyle({ key: PANEL_STYLE_KEY, style: '' });
      return Promise.resolve();
    }),
  );
  onChatNotification((message) => {
    void logseq.UI.showMsg(`Logseq AI · ${message}`, 'info', CHAT_NOTIFICATION_OPTIONS);
  });
  onContentLimit((message) => {
    void logseq.UI.showMsg(limitReport(message), 'warning');
  });
  logseq.useSettingsSchema(pluginSettingsSchema([]));
  const app = new PluginApp(parent.document);
  app.mountSettings();
  registerCommands(app);
  followLogseq(app, warnings);
  await app.start();

  log.info('ready; plugin origin =', globalThis.location.origin);
}
