import { dirname, join } from 'node:path';
import { app, dialog } from 'electron';
import { HelperApp } from './helper-app.ts';
import { readLocation } from './helper-files.ts';
import { HELPER_SWITCH, HELPER_TEXT, RENDERER, WINDOWS_APP_ID } from './helper-main-constants.ts';
import { registerHelperScheme, serveRenderer } from './renderer-protocol.ts';
import { restrictPermissions } from './window-security.ts';

/**
 * The Logseq AI helper app's main process, run by the loader the Orchestrator put into Electron. One copy runs at a
 * time; starting it again shows the chat (or, with `--toggle`, shows or hides it).
 */

function argumentAction(argv: readonly string[]): 'toggle' | 'show' | 'none' {
  if (argv.includes(HELPER_SWITCH.toggle)) return 'toggle';

  return argv.includes(HELPER_SWITCH.background) ? 'none' : 'show';
}

async function start(): Promise<HelperApp | null> {
  await app.whenReady();
  const location = await readLocation();

  if (!location) {
    dialog.showErrorBox(HELPER_TEXT.startFailed, HELPER_TEXT.noLocation);
    app.quit();
    return null;
  }

  // The helper's files sit beside this script: `main.js`, `preload.js` and `renderer/`.
  const folder = dirname(location.main);
  serveRenderer(join(folder, RENDERER.folder), location.orchestratorUrl);
  restrictPermissions();
  const helper = new HelperApp({ location, preload: join(folder, RENDERER.preload) });
  await helper.start(argumentAction(process.argv));
  return helper;
}

function main(): void {
  if (!app.requestSingleInstanceLock()) {
    app.quit();
    return;
  }

  registerHelperScheme();
  if (process.platform === 'win32') app.setAppUserModelId(WINDOWS_APP_ID);

  let helper: HelperApp | null = null;
  app.on('second-instance', (_event, argv) => void helper?.handle(argumentAction(argv)));
  // The chat lives in the tray: closing its window never quits the app.
  app.on('window-all-closed', () => undefined);
  start()
    .then((started) => {
      helper = started;
    })
    .catch((error: unknown) => {
      dialog.showErrorBox(HELPER_TEXT.startFailed, error instanceof Error ? error.message : String(error));
      app.quit();
    });
}

main();
