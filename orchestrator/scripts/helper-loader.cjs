'use strict';
// The Logseq AI helper app's loader. The Orchestrator copies it into Electron's resources/app/ when it builds the
// app. It reads helper-location.json in the Orchestrator data folder and runs the helper's main script named
// there, so plugin updates change the helper without changing the app (or, on macOS, its signature and
// microphone permission). It runs nothing else: no arguments, no environment, no network.

const { app, dialog } = require('electron');
const { readFileSync } = require('node:fs');
const { isAbsolute } = require('node:path');
const { locationFile } = require('./loader.json');

const HELPER_SCRIPT = /\.(c?js)$/u;

function helperMain() {
  const location = JSON.parse(readFileSync(locationFile, 'utf8'));
  const main = location && location.main;
  if (typeof main !== 'string' || !isAbsolute(main) || !HELPER_SCRIPT.test(main)) {
    throw new Error('helper-location.json names no helper script');
  }
  return main;
}

function showProblem(error) {
  const reason = error instanceof Error ? error.message : String(error);
  void app.whenReady().then(() => {
    dialog.showErrorBox(
      'Logseq AI',
      `The Logseq AI helper could not start: ${reason}\n\nUpdate the Logseq AI plugin, or remove the helper ` +
        'app in the panel and install it again.',
    );
    app.quit();
  });
}

try {
  require(helperMain());
} catch (error) {
  showProblem(error);
}
