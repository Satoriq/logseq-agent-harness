# Floating chat: pop-out window and the Logseq AI helper app

Plan from 2026-12-20. Step 1a is tested by the user. Steps 1b and 1c (panel 0.30.187 and 0.30.188), Phase 2 (Bridge 0.28.141, plugin 0.1.160) and Phases 3–7 (Bridge 0.28.142, panel 0.30.189, plugin 0.1.161) are built and wait for the user's test; what differs from this plan is in PLAN.md's log (2026-12-21). Read [`HANDOFF.md`](HANDOFF.md) and [`CODE-STANDARDS.md`](CODE-STANDARDS.md)
before the first step, and follow the rules in [Every step](#every-step) for each one.

## Context

Today the chat can float inside Logseq's page (`plugin/src/panel/floating-panel/`). Its "Always on top" only keeps it
above Logseq's own UI, because it is part of Logseq's page. The user wants a chat that floats above other apps too.

This plan adds two levels:

1. **Pop-out window (default, every OS).** The panel opens in its own Logseq window that stays above other apps. Plugin
   only, nothing to install.
2. **Logseq AI helper app (opt-in, Electron).** A small separate app, built on the user's computer from the official
   Electron download and started by the Bridge. It adds what Logseq's window cannot: every desktop, above full-screen
   apps, no title bar, a global shortcut, and its own microphone permission on macOS.

### Decided by the user

| Topic                 | Decision                                                                                          |
| --------------------- | ------------------------------------------------------------------------------------------------- |
| Default floating mode | Pop-out window from Logseq, on every OS                                                           |
| Advanced mode         | Electron helper app, turned on in settings, with an install flow                                  |
| Why Electron          | Same Chromium as Logseq: WebGPU voice models run unchanged on macOS, Windows and Linux. Not Tauri |
| How it is packaged    | Assembled on the user's machine from the official Electron download. No CI-built app              |
| Signing               | No Apple Developer ID or Windows certificate. The Bridge downloads with Node, like Logseq does    |
| Settings text         | Says the helper is for: every desktop, macOS microphone, always on top, global shortcut           |

### Verified facts (2026-12-20)

Checked in source or on the user's Mac. Re-check anything marked "verify" before building on it.

- **Logseq allows exactly one kind of new window.** Its `setWindowOpenHandler` allows `window.open('about:blank')` as a
  real Electron window and sends every other URL to the browser
  ([window.cljs](https://github.com/logseq/logseq/blob/master/src/electron/electron/window.cljs), same as the installed
  2.0.4 bundle). Its overrides win over the features string: `frame: true`, `titleBarStyle: 'default'`,
  `autoHideMenuBar`, `fullscreenable` and `webPreferences` (Logseq's preload).
- **Electron 42 takes `alwaysOnTop` from the features string.** The allowlist also has `width`, `height`, `left`,
  `top`, min and max sizes, `opacity`, `title` and `hiddenInMissionControl`, but not `type` or
  `visibleOnAllWorkspaces`
  ([parse-features-string.ts](https://github.com/electron/electron/blob/v42.11.16/lib/browser/parse-features-string.ts)).
  Width and height are the outer size, title bar included.
- **The pop-out closes with Logseq.** Electron destroys a child window when the opener's page goes away (reload or quit)
  ([guest-window-manager.ts](https://github.com/electron/electron/blob/v42.11.16/lib/browser/guest-window-manager.ts)).
- **The user tested it on macOS:** `window.open('about:blank', 'lsai-probe', 'width=440,height=640,alwaysOnTop=yes')`
  stays above other apps, but does not follow to other desktops and shows Logseq's title bar.
- **Logseq offers nothing more for that window.** Its main process has no IPC for all desktops, frameless windows or
  global shortcuts (every `handle` method in
  [handler.cljs](https://github.com/logseq/logseq/blob/master/src/electron/electron/handler.cljs) checked). Its only use
  of all desktops is a momentary flip to focus a main window. Window → Always on Top exists in its menu
  ([core.cljs](https://github.com/logseq/logseq/blob/master/src/electron/electron/core.cljs)).
- **Probe in the test instance (step 1a):** the pop-out's document is usable as soon as `window.open` returns;
  `left`/`top` off the screen are moved onto it by Electron; `minWidth`/`minHeight` hold; `pagehide` fires when the
  window closes; `screenX`/`screenY`/`outerWidth`/`outerHeight` give back exactly the bounds it was opened with.
  Opening a window under a name whose window is still closing throws "IPC method called after context was released".
- **Document Picture-in-Picture does not work in Electron**
  ([electron#39633](https://github.com/electron/electron/issues/39633)).
- **Logseq's binary cannot run our app.** Logseq.app has no `default_app.asar`. Its fuses do not block loading other app
  files (`OnlyLoadAppFromAsar` and asar integrity are off), but reusing it breaks on every Logseq update. Not used.
- **Logseq's microphone problem.** Logseq 2.0.4 is hardened-runtime signed without `com.apple.security.device.audio-input`,
  so launched from the Dock its microphone records zeros. A process spawned by the Bridge inherits the Bridge's macOS
  "responsible" app, which is Logseq's helper program, so a helper spawned directly would record zeros too. Start the
  helper with `open` so it is its own app.
- **Official Electron.app** is ad-hoc signed and not hardened, so its microphone works without that entitlement
  ([supaterm#618](https://github.com/supabitapp/supaterm/pull/618)).
- **WebGPU in Chromium on Linux** is on by default only for Intel Gen12+ (Chrome 144) and NVIDIA on Wayland (Chrome 147).
  Other GPUs need switches, which our own Electron can set
  ([browser support, Nov 2026](https://threejsresources.com/webgpu/browser-support)).
- **Downloads by Node carry no "from the internet" flag** (macOS quarantine, Windows Mark of the Web). The user tested
  this with Logseq's marketplace downloads. Our checks therefore have to be our own: pinned SHA-256 fingerprints.
- **Bridge boundaries today:** only the origin `lsp://logseq.com` is allowed
  (`bridge/src/configuration/bridge-configuration/index.ts`), and the only token scope is `plugin`
  (`bridge/src/security/token-authentication/types.ts`).
- **Note search for Bridge chats runs in Logseq's window** (`plugin/src/app/bridge-channels.ts`), so the helper gets it
  only while Logseq is open.
- **The panel is ready for another document.** `isNode()` checks `nodeType`, there are no `instanceof` DOM checks, and
  the Logseq-page assumptions sit in `plugin/src/app/` (9 references to `parent`). Shortcuts listen on the panel root
  (`panel/panel-shell/panel-keys.ts`). Its CSS is one string (`plugin/src/styles/panel-theme.ts`) that uses three
  Logseq variables, `[data-theme='dark']` and `html.is-mac`. Only 13 of 362 plugin files call the Logseq SDK directly.

### What each mode gives

| Need                                  | Floating in Logseq | Pop-out window              | Helper app                                   |
| ------------------------------------- | ------------------ | --------------------------- | -------------------------------------------- |
| Above other apps                      | No                 | Yes (Wayland may ignore it) | Yes                                          |
| Every desktop, above full-screen apps | No                 | No                          | macOS and Linux X11. Windows: Task View menu |
| No title bar                          | n/a                | No (Logseq forces it)       | Yes                                          |
| Global shortcut                       | No                 | No                          | Yes                                          |
| macOS microphone without Logseq + Mic | No                 | No                          | Yes (its own permission)                     |
| Works while Logseq is closed          | No                 | No                          | Yes, Bridge models. Note search needs Logseq |
| Browser-local chat models             | Yes                | Yes                         | Not in v1 (needs a Bridge-backed graph port) |
| Voice models (WebGPU)                 | Yes                | Yes                         | Yes, downloaded again into its own cache     |
| Needs the Bridge                      | No                 | No                          | Yes                                          |
| Install                               | None               | None                        | One download of Electron (about 100 MB)      |

## Architecture

```text
Logseq (plugin panel)  ── docked / floating / pop-out window (all in Logseq's process)
        │ settings card: install, remove, show helper
        ▼
Bridge (Node, at login) ── downloads + checks + assembles Electron, starts and restarts the helper,
        │                  serves chats, approvals, models and graph access as today
        ▼
Helper app (Electron)   ── frameless window, every desktop, global shortcut, tray, microphone, WebGPU
                           runs a helper build of the panel; talks to the Bridge with its own token
```

Files on disk after installing (paths per OS follow the Bridge's data folders):

| OS      | Electron runtime                                      | What the user starts / sees                   |
| ------- | ----------------------------------------------------- | --------------------------------------------- |
| macOS   | copied into `~/Applications/Logseq AI.app`            | "Logseq AI" app (no Dock icon, a tray icon)   |
| Windows | `%LOCALAPPDATA%\LogseqAI\helper\electron-<version>\`  | Unmodified `electron.exe`, branded at runtime |
| Linux   | `~/.local/share/logseq-ai/helper/electron-<version>/` | `electron`, branded at runtime                |

Our helper code is plain JavaScript staged into `plugin/helper/` by the build, like `plugin/bridge/`, so plugin updates
update it without touching the Electron files. A small loader in Electron's `resources/app/` folder reads the helper's
location from the Bridge data folder and loads it. On macOS the bundle's signature then stays the same across plugin
updates, and so does the microphone permission. Only a new Electron version asks again.

## Phases

Work in this order. Each step ends in something the user can test. Stop after each step for the user's test.

### Phase 1: pop-out window (plugin only, every OS)

**1a. Open, close, dock again.**

- Add a "Pop out" action beside the float/dock button (`panel/floating-panel/buttons.ts`, text in
  `floating-panel-constants.ts`).
- Open it with Logseq's window: `parent.open('about:blank', POPOUT_WINDOW_NAME, features)` with `alwaysOnTop=yes`,
  `title=Logseq AI`, `minWidth`/`minHeight` from `floating-panel/geometry.ts`, and saved `left`/`top`/`width`/`height`.
  All feature names and limits go in a constants file.
- Mount the panel in the new document. `PanelHost` (`app/panel-host.ts`) passes `this.#options.doc` today; it must use
  the mount's document. Add a pop-out mount beside `PanelMount` (`app/panel-mount/`) that fills the window and has no
  resize handles.
- First decide by a probe in the test instance: create a new `Panel` in the pop-out (state comes back from stores) or
  move the existing root with `adoptNode`. Check that drafts, open tabs, a running turn and the scroll position survive.
  Prefer a new `Panel`, since components already own their listeners through `AbortSignal`.
- Set `document.title` to "Logseq AI".
- When the user closes the window (`pagehide`), dock the panel back in its previous mode. When the plugin unloads
  (`logseq.beforeunload` in `app/plugin-entry.ts`), close the window first, or a window with dead code stays open.
- Save the bounds (`screenX`, `screenY`, `outerWidth`, `outerHeight`) on resize and close in a new setting, then reopen
  there, kept on a visible screen.

**1b. Look and behaviour inside the pop-out.**

- Inject the same CSS string (`styles/panel-theme.ts`) as a `<style>` in the pop-out head.
- Copy `data-theme` and the `is-mac` class from Logseq's `<html>`, and the three `--ls-*` values the CSS uses. Follow
  theme changes with a `MutationObserver` on Logseq's `<html>`.
- Audit every listener on `document` or `window` in panel and chat code: `grep -rn "addEventListener" plugin/src` for
  `doc.`, `view.`, `globalThis` and `parent`. Each must use the panel root's `ownerDocument` and `defaultView`. Known
  ones: `floating-panel/buttons.ts` (dismiss on the document) and the context popover.
- Popups, menus and dialogs (`PopupMenu`, `ContextPopover`, `ModalDialog`, the terms notice) must open inside the
  pop-out.
- Check dictation and its shortcuts from the pop-out, including Command-Shift-H.
- Copying uses `globalThis.parent.document` (`app/logseq-host.ts`); make it use the panel's document.

**1c. Settings and wording.**

- ~~Rename the in-Logseq "Always on top" option.~~ The user kept "Always on top"; a line under it says it covers
  Logseq's own sidebars and pages (built in 0.30.188).
- Add a short explanation of the pop-out's limits (title bar, one desktop, no shortcut, closes with Logseq, macOS
  microphone as in Logseq), pointing to the helper app. Built in 0.30.188 without the helper link, which waits for the install card
  (Phase 6).

Tests: unit tests for the features string and bounds clamping (`plugin/test/`). A Playwright case may cover the mount
in a second document (`npm run test:ui`). Manual checks in the test instance on DevTools port 9223: open, type, send,
approve a change, dictate, change the theme, close, reopen at the same place, reload the plugin.

### Phase 2: the Bridge downloads and assembles Electron

New module `bridge/src/automation/helper-app/`, built like `automation/microphone-launcher/`. Commands and a route first;
no panel UI yet.

**2a. Pinned manifest.**

- New script `plugin/scripts/pin-electron.mjs`, like `pin-native-models.mjs`. It reads one release's `SHASUMS256.txt`
  from `github.com/electron/electron/releases` and writes the version, asset name, size and SHA-256 for darwin-arm64,
  darwin-x64, win32-x64, win32-arm64, linux-x64 and linux-arm64 into `bridge/src/automation/helper-app/electron-manifest.ts`.
  It supports `--check`. The plugin never runs it, so shipped fingerprints come from the repo.
- Pin the newest stable Electron at the time. Logseq 2.0.4 uses 42.11.16, which the voice code is known to work on.
  Record the reason for the choice in PLAN.md.

**2b. Download and check.**

- Fetch with Node's `fetch`, stream to a temporary file in the Bridge data folder, and stop on a size mismatch.
- Verify SHA-256 against the manifest. On mismatch, delete the file and install nothing.
- Report progress (bytes, phase) for the status route.

**2c. Extract and assemble.**

- Extract with system tools: macOS `ditto -x -k` (keeps the bundle's symlinks), Windows `tar.exe -xf` (built in), Linux
  `unzip`. If `unzip` is missing, say so; installing it needs the user's OK. Extract into a temporary folder, check the
  expected layout, then rename into place.
- Write the loader into Electron's `resources/app/` (`Contents/Resources/app/` on macOS): `package.json` plus a short
  `loader.js` that reads `helper-location.json` from the Bridge data folder and loads our helper's main script.
- **macOS:**
  - Copy `Electron.app` to `~/Applications/Logseq AI.app`. With PlistBuddy, set `CFBundleName`,
    `CFBundleDisplayName`, `CFBundleIdentifier` (`local.logseq-ai.helper`), `NSMicrophoneUsageDescription` and
    `LSUIElement`, and set the icon.
  - Turn off the `RunAsNode`, `EnableNodeOptionsEnvironmentVariable` and `EnableNodeCliInspectArguments` fuses by
    writing the bytes after the fuse sentinel. Otherwise any program could run our app as Node and use its
    microphone permission.
  - Remove `default_app.asar`, re-sign ad hoc (`codesign --force --deep --sign -`), then run
    `codesign --verify --deep --strict`.
  - Never use the hardened runtime without a Developer ID: it would block the microphone.
- **Windows:** never modify `electron.exe`, so its fingerprint stays the official one Defender already knows. Brand
  the app at runtime: window icon, `app.setAppUserModelId`, title.
- **Linux:** check that Electron's sandbox can start. On Ubuntu 24.04 and later, AppArmor blocks it from a plain
  download.
  - If it is blocked, the status reports it with the exact one-time command for the user to run with sudo: an AppArmor
    profile we ship in the repo, or a setuid `chrome-sandbox`.
  - Never run sudo ourselves, and never fall back to `--no-sandbox`.
- Write `helper-location.json` (owner-only) pointing at the staged `plugin/helper/` beside the Bridge.

**2d. Route and command.**

- `GET /v1/helper`: installed, version, path, running, update available, Linux sandbox state, install progress.
- `POST /v1/helper` with `{ "confirm": true }`: install or update. `DELETE /v1/helper` with `confirm`: stop and remove
  the app and the runtime, keeping settings.
- Plugin token only, like `http/microphone-launcher-route.ts`. Models and connected apps must never reach it. Record
  installs in the audit log.
- A CLI command through `plugin/scripts/bridge.sh`: `helper status | install | remove`. It asks for confirmation.

**Built (Bridge 0.28.141).** Electron 45.8.2 is pinned. Deviations, each in PLAN.md's log: install and remove are
`POST /v1/helper` with `action` (no `DELETE`, which CORS does not allow); Windows keeps its runtime in the Bridge data
folder; Linux uses a setuid `chrome-sandbox`; `plutil -replace` instead of PlistBuddy; no icon yet; `running` waits
for Phase 4. On every Bridge start, `helper-location.json` follows the helper's files after a plugin update.

Tests: Bridge tests with a local fake download server and fixture zips (no network). Cover checksum mismatch, size
mismatch, a zip entry with `..` or an absolute path (rejected), a symlink pointing outside (rejected), and a second
install while one is running. Assembly is checked with fakes for `ditto`, PlistBuddy and `codesign`, as
`microphone-launcher` does. Manual: the user runs `bash plugin/scripts/bridge.sh helper install` on the Mac (this
downloads Electron, so ask first) and inspects `~/Applications/Logseq AI.app` with `codesign -dv`.

### Phase 3: the helper shell (window, shortcut, tray, security)

New source root `helper/` (TypeScript) with a README stating its ownership rules, like `bridge/src/` and `plugin/src/`.
The build bundles it into `plugin/helper/` (main, preload, renderer). Add `helper/**` to the root ESLint and Prettier
globs and to `npm run typecheck`.

**3a. Main process.**

- One instance (`requestSingleInstanceLock`); a second launch shows the window.
- A frameless window (`frame: false`) with `alwaysOnTop: true`. On macOS and Linux:
  `setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true })`.
- On macOS, try `type: 'panel'` so typing does not take focus from the app underneath. Keep it only if text input,
  approvals and dictation work.
- The panel header is the drag region (`-webkit-app-region: drag`, buttons `no-drag`). That CSS applies only in the
  helper.
- Remember bounds per display; reuse `floating-panel/geometry.ts`, moved to `core/src/shared/` so both use it.
- Idle opacity with `setOpacity` (now possible, unlike in Logseq's window).
- `globalShortcut` toggles the window. The shortcut is configurable, and a failed registration is reported to the
  settings card. Default: propose `CommandOrControl+Shift+Space` and check it for conflicts on each OS and with AltGr
  layouts.
- A tray icon with Show/Hide, Open Logseq and Quit helper.

**3b. Security (required before any real content).**

- `contextIsolation: true`, `sandbox: true`, `nodeIntegration: false`, `webSecurity: true`.
- The UI loads only from a privileged custom scheme, `logseq-ai-helper://app/` (`standard`, `secure`,
  `supportFetchAPI`, `corsEnabled`), served from `plugin/helper/renderer/`. A secure context gives WebGPU and the
  microphone.
- Strict CSP:
  - `connect-src`: the Bridge on 127.0.0.1 and the exact model hosts transformers.js uses (verify the list).
  - `worker-src 'self' blob:`.
  - `'wasm-unsafe-eval'` for ONNX Runtime.
  - Nothing remote for scripts.
- Deny navigation and `window.open`. Open http/https links with `shell.openExternal` after checking the scheme.
- The permission handler allows only audio `media` for our origin and denies everything else.
- The preload exposes a minimal typed API (Bridge port and token, toggle, opacity, notifications). Validate the sender
  of every IPC message.

**3c. Self-check page** (before the real panel): microphone level meter, WebGPU adapter info, shortcut state and
which desktop rules apply. This page is what the user tests in this phase.

Tests: pure logic (bounds, shortcut parsing, permission and URL decisions) gets `node --test` tests without Electron.
Manual checks on macOS:

1. Switch desktops: the window follows.
2. Put another app in full screen: the window stays above it.
3. Use the shortcut from another app: it shows and hides the window.
4. Typing works.
5. The microphone prompt names "Logseq AI", and the level meter moves when launched by the Bridge.
6. WebGPU reports an adapter.

**Built (plugin 0.1.161).** `helper/src/main/`. A normal window with `visibleOnFullScreen`, not `type: 'panel'` (open
question 2); `geometry.ts` is imported from the plugin, not moved. The tray menu adds Self-check.

### Phase 4: the Bridge runs and pairs the helper

- A supervisor in `bridge/src/automation/helper-app/`:
  - When the helper is enabled and installed, start it at Bridge start. On macOS use `open -g -a` with the app path,
    never a direct spawn (the microphone trap). On Windows and Linux use `spawn`.
  - Restart it with backoff after a crash, judging by the helper's connection or the child's exit. Stop it on
    disable or remove.
- A new token scope `helper` (`security/token-authentication/`), created on install and stored owner-only. It has the
  panel's chat and approval routes, but never setup, agent control, the microphone launcher or the helper install
  route. It can be revoked from the settings card.
- Add `logseq-ai-helper://app` to `allowedOrigins`. Do not allow the `null` origin.
- `POST /v1/helper/toggle` (plugin token) lets the Logseq panel show the helper. The same action as a CLI command
  (`bridge.sh helper toggle`) is the fallback shortcut on desktops without global shortcuts (Wayland): the user binds
  it in their desktop settings.
- The helper keeps a session Bridge (started with `start-session`) alive as an authenticated client. Check the idle
  stop.

Tests: Bridge tests for the token scope (each route allowed or refused), the origin check and supervisor restarts with
a fake helper process.

**Built (Bridge 0.28.142).** `helper-supervisor.ts`, `helper-control-route.ts`, `HELPER_SCOPE_ROUTES`. The token is
renewed from the route (`POST /v1/helper/renew-token`), not yet from a card button.

### Phase 5: the panel inside the helper

- Add a host layer. One interface (settings storage, styles, theme, notifications, copy, open link, the Logseq-only
  parts) with two implementations: the current Logseq host and a helper host. Move the 13 SDK-using files behind it;
  no behavior change in Logseq (characterization tests first).
- The helper host:
  - Stores settings in the helper's own storage. Settings shared with the Bridge stay in the Bridge.
  - Follows the system theme (`prefers-color-scheme` sets `data-theme`).
  - Uses Electron notifications.
- Engines in the helper v1: Bridge models and the voice models. Browser-local chat models are hidden: they need a
  graph port backed by Bridge reads (later).
- Note search works while Logseq is open, through the existing channel. Show a short notice when it is not available.
- A second webpack entry builds the helper renderer into `plugin/helper/renderer/`. Keep `index.html`'s `?__v__=`
  rule in mind for the Logseq bundle only.

Tests: existing plugin tests stay green; host-layer unit tests; a Playwright run of the helper renderer against a fake
Bridge. Manual: send a chat, approve a write in **AI Sandbox**, dictate, with Logseq open and closed.

**Built (plugin 0.1.161), differently:** no host layer. The renderer composes `Panel` with helper services
(`helper/src/renderer/helper-panel.ts`); no Electron notifications yet. The Playwright run uses a stub preload and no
Bridge (`helper` smoke script in the TESTING section).

### Phase 6: settings card and install flow

New `plugin/src/settings/floating-helper-card/`, built like `settings/bridge-service-card/`, with its text in
`floating-helper-card-constants.ts`. It has these states:

- **No Bridge, or a Bridge too old:** "Install the Bridge first".
- **Off:** the description below, plus "Install helper app".
- **Confirm dialog** (`ModalDialog`): what is downloaded, from where, size, disk use, where it goes. No administrator
  rights. On Linux, possibly one sudo command. Voice models download again for the helper.
- **Installing:** progress for download, checking, building and starting. Cancel is possible.
- **Linux sandbox blocked:** the command with a copy button and "Check again".
- **Installed:** "Show helper", the shortcut field, "Start with the Bridge", "Remove helper app".
- **Update available** (a new pinned Electron): "Update (downloads Electron <version>)". This asks again, because it
  downloads.
- **Errors:** a plain message and a retry button.

The panel's mode control then offers: Docked, Floating in Logseq, Pop-out window, and (when installed) Helper app.

**Draft settings text** (check wording with the user):

> **Logseq AI helper app**
> A small separate app for the chat, started by the Bridge. Turn it on if you want:
>
> - the chat on every desktop and above full-screen apps (macOS and Linux; on Windows, one right-click in Task View);
> - a shortcut that shows and hides it from any app;
> - a chat that stays on top on Windows and Linux too, without a title bar, even on Linux desktops where the pop-out
>   can't stay on top;
> - its own microphone permission on macOS, so dictation works without "Logseq + Mic".
>
> It also works while Logseq is closed, with Bridge models. Note search needs Logseq open.
> It needs the Bridge. It downloads Electron <version> (about 100 MB) once from Electron's official GitHub releases,
> checks its fingerprint, and builds the app on this computer. No administrator rights; some Linux systems need one
> sudo command.

**Built (plugin 0.1.161)** as `settings/helper-app-card/`, under a "Logseq AI app" heading after the Bridge's URL
and token. Confirmation with the system dialog, as the Bridge card does; no cancel during an install; the panel's
top bar gets a "show in the app" button instead of a fourth mode.

### Phase 7: Windows and Linux, release, docs

- **Windows:** test on a real machine:
  - No prompt when the Bridge downloads Electron.
  - A Defender scan is clean.
  - Smart App Control, where it is on: does it allow the official `electron.exe`?
  - The taskbar icon and name are right (AppUserModelId).
  - The system microphone switch works.
  - The Startup entry survives a reboot.
- **Linux:** the sandbox command on Ubuntu 24.04+. On Wayland: always-on-top (try the helper under XWayland,
  `--ozone-platform=x11`), global shortcuts (does the pinned Electron use the GlobalShortcuts portal? verify), and the
  CLI-shortcut fallback. Add an optional WebGPU switch for GPUs Chromium leaves off.
- **Release:**
  - Stage `plugin/helper/` in the build and add it to `package-release.mjs`'s allow-list and `.gitignore`. Electron
    itself is never in the zip.
  - The uninstall scripts also stop the helper. The Bridge's uninstall keeps the downloaded runtime, like Node; the
    settings card removes it.
- **Docs:** a HANDOFF section, PLAN.md rows, README (user-facing), PROJECT-LIMITS if the limits change.

**Done for macOS (plugin 0.1.161):** the release zip carries `helper/`, the uninstall scripts stop the app on every
system, docs updated. The Windows and Linux checks above still need real machines.

## Security rules for the whole feature

- Everything the helper shows is untrusted: notes, web pages, model output. Keep its renderer sandboxed and its CSP
  strict; never `--no-sandbox`.
- The only native program is Electron's own release, checked against the pinned SHA-256. We never ship an `.exe` or
  `.app` of our own, and never strip quarantine flags or turn off any OS protection.
- Installing, updating and removing need the user's click in the panel (`confirm: true`), never a model or a connected
  app.
- The helper token never reaches models, logs or chat text. Its file is owner-only.
- Re-check privacy, graph identity and approvals in the Bridge as today; the helper is a client like the panel, not a
  new trust level.

## Open questions

1. Electron version to pin. Check that the voice models run on it, and on Linux.
2. macOS `type: 'panel'` against a normal window with `visibleOnFullScreen`: which one keeps typing and approvals
   working?
3. Default shortcut, and conflicts with AltGr keyboard layouts.
4. ~~Pop-out: a new `Panel` or moving the root (Phase 1a probe).~~ A new `Panel`: moving the root kept drafts and
   node listeners but reset scroll, and left the 13 document-level listeners and the popups on Logseq's window.
   Drafts are handed to the new panel by tab id (PLAN.md, 2026-12-20).
5. Linux: `unzip` on stock desktops; Wayland global shortcuts in the pinned Electron.
6. Windows Smart App Control and the official `electron.exe`.
7. Types for Electron's API: the `electron` npm package as a dev dependency (with its binary download skipped) or
   hand-written declarations. Adding a package needs the user's OK.
8. Later: browser-local chat models in the helper through a Bridge-backed graph port.

## Needs the user's OK before doing it

- Downloading Electron on the user's Mac for Phase 2 and 3 tests.
- Adding any npm package (see open question 7).
- Changing any system setting, including a desktop shortcut binding on Linux.
- Graph writes during tests: only in **AI Sandbox**.

## Every step

- Small steps the user can test one at a time. Each gets a TESTING.md section with exact commands.
- Follow CODE-STANDARDS: shared DOM helpers, names in `*-constants.ts`, functions at most 50 lines, complexity 10, 3
  parameters, no lint suppressions.
- Plugin: `cd plugin && npm run typecheck && npm test && npm run build` (and `npm run test:ui` for UI changes).
- Bridge: `cd bridge && node --test --test-timeout=60000 "test/**/*.test.ts"` outside the Claude Code sandbox, and
  `npm run typecheck:bridge` from the root.
- `npm run verify` before calling a step done.
- Bump `PANEL_VERSION` (`plugin/src/metadata/panel-version.ts`), and `BRIDGE_VERSION`
  (`core/src/contracts/bridge-version.ts`) when the Bridge changes.
- When the plugin bundle changes, bump `version` in `plugin/package.json`, both entries in `package-lock.json`, and the
  `?__v__=` in `plugin/index.html`, or Logseq keeps running the cached bundle.
- Add a PLAN.md decisions-log row per step. The first row records this plan.
- Test the pop-out in the test instance (DevTools port 9223), whose Bridge follows the real graph: no Bridge writes from
  it.
