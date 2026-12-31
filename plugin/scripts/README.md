# Logseq AI Orchestrator installers

These scripts are shipped beside the plugin so the copied setup command can run the exact Orchestrator
version packaged with that plugin.

- `install-macos.sh` registers the Orchestrator as a macOS LaunchAgent. It runs on the Node inside Logseq (the app's
  helper program with `ELECTRON_RUN_AS_NODE=1`), or on an installed Node 24+ if Logseq's does not work. It
  never downloads one.
- The `logseq-ai-start`, `logseq-ai-setup` and `logseq-ai-uninstall` apps on macOS run the matching script
  through `run-in-background.sh`. A failed launch falls back to the corresponding `.command` in Terminal.
  The panel follows `orchestrator/setup-result.txt`. Logs go to `~/Library/Application Support/logseq-ai/logs/setup.log`.
- `start-session.sh` and `start-session.ps1` run `session` without login registration. The Orchestrator stops after
  three idle minutes when no authenticated clients or jobs need it.
- `orchestrator.sh` runs any Orchestrator command on the same runtime, for example `bash orchestrator.sh doctor`.
- `install-linux.sh` uses an installed Node 24+, else Logseq's own program (found through the `logseq` command it
  installs), else downloads a user-only Node. It then runs the Orchestrator's own `agent install`: a systemd user service,
  else an XDG autostart entry. The terminal fallback tries Logseq’s runtime first if the background
  launch failed with an installed Node.
- `logseq-ai-setup.sh` and `logseq-ai-uninstall.sh` are what the panel's buttons start on Linux. A desktop shows a
  script in an editor, so the panel registers it for a `logseq-ai-setup:` link in `~/.local/share/applications` and
  opens that link (`src/app/orchestrator-service/linux-setup-link.ts`). They use `run-in-background.sh`, log to
  `~/.local/share/logseq-ai/logs/setup.log` and never download a Node. The script removes the registration first, and
  runs only when the panel has just written `pending` or `pending-terminal` to `orchestrator/setup-result.txt`, because a web page can open a
  link too.
- `install-windows.ps1` uses the running or installed Logseq, else an installed Node 24+, else downloads one to
  `%LOCALAPPDATA%\LogseqAI` (not with `-NoDownload`). Then `agent install` puts one file in the user's Startup folder.
- `logseq-ai-setup.cmd` and `logseq-ai-uninstall.cmd` are what the panel's buttons open on Windows. They run
  `launch-orchestrator.cmd` and `run-in-background.ps1`. The visible retry prefers PowerShell 7 and an installed
  Node. If the detached child fails, PowerShell can start it directly. The log is `%LOCALAPPDATA%\LogseqAI\setup.log`.
- `lib.sh` and `lib.ps1` hold what the scripts of one kind share, and `orchestrator.ps1` is `orchestrator.sh` for Windows.
  Windows PowerShell 5.1 misreads anything but ASCII in these files, so a test keeps them ASCII.
- The matching uninstall scripts stop and remove only that auto-start registration. They retain
  the Orchestrator's local data (chats, settings, tokens) and the downloaded Node runtime.

## Build and packaging

[stage-orchestrator.mjs](stage-orchestrator.mjs) stages the runtime under `plugin/orchestrator/` and shared source
under `plugin/core/`. It copies PDFium’s JavaScript, WebAssembly and license files from the plugin
dependencies. The installed Orchestrator can run without `node_modules`.

[package-release.mjs](package-release.mjs) checks an explicit list of runtime files. The ZIP includes
the built panel and helper, staged Orchestrator and core, installer scripts, licenses, third-party notices,
icon and README preview. It rejects development files. For commands and tag checks, see the
[release checklist](../../marketplace/SUBMISSION.md#release).

## Model manifests

`pin-native-models.mjs` regenerates `src/engine/gpu/native-model-manifests.ts`, the pinned commit,
size and SHA-256 of every file each browser-local model loads. Run it only after deliberately changing
a model or its revision (`--check` compares without writing). It contacts huggingface.co; the plugin
never runs it, so shipped fingerprints come from the repo, not from the server that serves the files.

`pin-electron.mjs` and `pin-tunnel-client.mjs` do the same for the two programs that the Orchestrator downloads from GitHub
after a click: Electron for the helper app, and OpenAI's tunnel program for ChatGPT's site. Both use `pin-release.mjs`.
