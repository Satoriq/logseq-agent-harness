import { HELPER_ORIGIN } from '../../../core/src/contracts/helper-app.ts';

/** Names, sizes and texts of the helper app's main process (`docs/FLOATING-CHAT-PLAN.md`, Phase 3). */

export const HELPER_NAME = 'Logseq AI';
/** Windows groups the tray icon and notifications under this id. */
export const WINDOWS_APP_ID = 'local.logseq-ai.helper';

/** Command-line switches; the Orchestrator passes them (`orchestrator/src/automation/helper-app/system-tools.ts`). */
export const HELPER_SWITCH = { background: '--background', toggle: '--toggle' } as const;

/** Written by the Orchestrator into Electron's `resources/app/`, beside the loader. */
export const LOADER_CONFIG_FILE = 'loader.json';
/** The helper's own files, in Electron's per-app data folder. */
export const WINDOW_BOUNDS_FILE = 'window-bounds.json';

export const RENDERER = {
  folder: 'renderer',
  script: 'renderer.js',
  preload: 'preload.js',
  index: `${HELPER_ORIGIN}/`,
  selfCheck: `${HELPER_ORIGIN}/#self-check`,
} as const;

/** The only page the helper serves itself: everything else comes from the `renderer` folder. */
export const INDEX_HTML = `<!doctype html>
<html lang="en">
<head><meta charset="utf-8"><title>${HELPER_NAME}</title></head>
<body><script src="/${RENDERER.script}"></script></body>
</html>
`;

export const CONTENT_TYPE: Readonly<Record<string, string>> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json',
  '.wasm': 'application/wasm',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.txt': 'text/plain; charset=utf-8',
};

/** The window's content rules. Hugging Face serves model files from its own CDN (`*.hf.co`). */
export function contentSecurityPolicy(orchestratorUrl: string): string {
  return [
    "default-src 'self'",
    "script-src 'self' 'wasm-unsafe-eval'",
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data: blob: https:",
    "font-src 'self' data:",
    "media-src 'self' blob: mediastream:",
    `connect-src 'self' ${orchestratorUrl} https://huggingface.co https://*.hf.co blob: data:`,
    "worker-src 'self' blob:",
    "object-src 'none'",
    "base-uri 'none'",
    "frame-src 'none'",
    "form-action 'none'",
  ].join('; ');
}

export const CHAT_WINDOW = {
  width: 440,
  height: 640,
  minWidth: 320,
  minHeight: 320,
  /** Under the menu bar or above the taskbar, from the screen's edge. */
  margin: 24,
  darkBackground: '#1f1f1f',
  lightBackground: '#ffffff',
  saveDelayMs: 500,
} as const;

export const SELF_CHECK_WINDOW = { width: 460, height: 560 } as const;

/** The Orchestrator's event stream: reconnects after this; the token file is read again each time. */
export const ORCHESTRATOR_LINK = {
  retryMs: 2_000,
  maxRetryMs: 30_000,
  reportTimeoutMs: 5_000,
} as const;

export const TRAY_ICON = {
  /** Points; macOS draws the menu bar at 22 pt, Windows and Linux trays at 16 px. */
  size: 16,
  scales: [1, 2],
  /** Windows and Linux trays are not tinted by the system: a fixed accent colour, as BGRA. */
  accent: [0xd6, 0x8a, 0x3b, 0xff],
  /** macOS template images are black with alpha; the system tints them. */
  template: [0x00, 0x00, 0x00, 0xff],
} as const;

/** The tray icon's shapes, in units of its size. */
export const TRAY_SHAPE = {
  bubble: { left: 0.06, right: 0.94, top: 0.1, bottom: 0.7, radius: 0.2 },
  tail: [
    [0.22, 0.68],
    [0.46, 0.68],
    [0.2, 0.94],
  ],
  dots: { y: 0.4, xs: [0.3, 0.5, 0.7], radius: 0.075 },
} as const;

export const HELPER_TEXT = {
  tooltip: HELPER_NAME,
  showHide: 'Show or hide chat',
  openLogseq: 'Open Logseq',
  selfCheck: 'Self-check…',
  quit: 'Quit Logseq AI',
  noLocation: 'The Orchestrator has not set this app up yet. Install the helper app from the Logseq AI panel.',
  startFailed: 'Logseq AI could not start',
  shortcutTaken: 'Another app already uses this shortcut. Pick another one in the Logseq AI settings.',
} as const;

/** Logseq's own link scheme opens the app. */
export const LOGSEQ_URL = 'logseq://';
