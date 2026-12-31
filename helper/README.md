# `helper/`: the Logseq AI app

The chat panel in its own small Electron app: above every other app and desktop, shown and hidden with a global
shortcut, with its own microphone permission. [Design and lifecycle](../docs/FLOATING-CHAT-PLAN.md).

The Orchestrator builds the app from the official Electron release it pins (`orchestrator/src/automation/helper-app/`), starts it
and keeps it running. The app is only Electron plus a loader; the loader runs `plugin/helper/main.js`, which the
plugin build makes from this folder (`plugin/webpack.helper.config.js`). A plugin update changes the helper without
changing the app or its signature.

## Folders

- `src/main/`: the main process (Node and Electron). One instance; the frameless, always-on-top chat window; the tray
  icon; the two global shortcuts (show or hide, and voice); the `logseq-ai-helper://app` scheme that serves the window with a strict CSP; the event
  stream to the Orchestrator (`/v1/helper/events`), which is how the Orchestrator knows the app runs.
- `src/preload/`: the only orchestrator from the window to the main process: a few fixed requests (`helper-api.ts`).
- `src/renderer/`: the window. It mounts the plugin's own `Panel` with helper services: the Orchestrator with the helper's
  token, preferences in the window's storage, dictation with the plugin's speech code. Also the self-check page.
- `src/shared/`: the preload API and its IPC channel names, used by all three.
- `types/electron.d.ts`: the part of Electron's API the helper uses, written by hand (no `electron` package).

## Rules

- Security first. The window is sandboxed (`contextIsolation`, `sandbox`, no Node), loads only from its own scheme,
  navigates nowhere and opens no windows; http(s) links go to the default browser. Permissions: the microphone (audio
  only) and clipboard writes, for its own origin only. Every IPC message is checked for its sender.
- The Orchestrator stores the helper token in `helper/` under its data folder, in the owner-only file
  `helper-token.json`. [HELPER_SCOPE_ROUTES](../orchestrator/src/http/routes/api-router.ts) allows chats,
  reviews, shared tabs, note search, jobs, the Inbox, diagnostics and reads such as settings and
  provider status. Use the Logseq panel for shared preferences, API keys and installations.

- No Logseq SDK here. Code shared with the plugin is imported from `plugin/src/` only where it has no SDK use at
  runtime (the build fails loudly if `@logseq/libs` sneaks in: check `plugin/helper/renderer/*.js`).
- The same code standards as the rest (`docs/CODE-STANDARDS.md`); the renderer follows the plugin's DOM rules.

## Checks

```bash
npm run typecheck:helper          # from the repo root: main/preload and the renderer
cd plugin && npm run build:helper # builds plugin/helper/
```
