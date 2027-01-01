# Orchestrator startup experiments on macOS

These measurements compare prototypes from December 2026. The shipped plugin uses a session
launcher and a separate login service. See [current setup](GUIDE.md#starting-the-orchestrator) and
[installer ownership](../plugin/scripts/README.md) before changing either path.

Tested on 18 December 2026 with Logseq Desktop 2.0.4, macOS 26.7.1, the staged Orchestrator 0.28.136 and Logseq Helper’s Node 24.19.0.

## Three ways to start the existing Orchestrator from Logseq

Tested on 20 December 2026 with the live 0.1.151 plugin frame in Logseq Desktop 2.0.4, the Orchestrator 0.28.138
from the checksum-verified plugin 0.1.153 ZIP, and Logseq Helper's Node 24.19.0 on Apple Silicon.
These were separate experiments. None requires a replacement implementation of the Claude or Codex providers.

| Trigger                            | What was running before the trigger                              | Observed startup                               | Setup needed                                                 |
| ---------------------------------- | ---------------------------------------------------------------- | ---------------------------------------------- | ------------------------------------------------------------ |
| Plugin opens a small native app    | No test service                                                  | Health after 1,303 ms, 402 ms and 322 ms       | Bundle the launcher with the plugin                          |
| Plugin sends a health request      | macOS holds a loopback socket, no Orchestrator process           | First response after 742 ms, 387 ms and 309 ms | Register a socket job once and support an inherited listener |
| A file appears in a request folder | macOS watches the directory, no Orchestrator process or listener | Port ready after 482 ms, 479 ms and 535 ms     | Register a directory job once                                |

The numbers are individual observations with different timing boundaries. In all three tests, the real
plugin used `logseq.Net.request` against a separate port. Unauthenticated chat listing returned 401, pairing
returned 200 and authenticated chat listing returned 200. The harness prepared a temporary proof file for
each attempt. No graph writes, saved plugin tokens, actual model calls or changes to the user's Orchestrator were
needed. The graph was outside AI Sandbox, so the file-trigger test used an external marker, never a write from
Logseq. Temporary jobs were unloaded and test ports checked after use.

### Plugin launch without service registration

A 33 KiB compiled macOS executable inside an LSUIElement app used `posix_spawn` to start the installed
Logseq Helper with `ELECTRON_RUN_AS_NODE=1`, a fixed Orchestrator entry point and the single argument `start`.
It redirected standard streams and exited. No shell, Terminal window, separate Node install or login item.
The first and third attempts used `logseq.App.openPath` and the second used `parent.apis.openPath`. No user
activation was present. Each test child was stopped separately. Replaying a consumed pairing request
returned 403. The SDK method works in this build but is absent from the
[declared App API](https://github.com/logseq/logseq/blob/2.0.4/libs/src/LSPlugin.ts#L395-L405).

This is the simplest choice for first use. Verify a distributed, signed and notarized build separately.
The temporary app used writable resources for test pairing. Production must keep mutable files outside sealed
resources and ensure it only launches trusted code. Provide a deliberate stop and handle idle shutdown.

### Socket and directory activation

- **Socket.** A temporary [launchd job](https://developer.apple.com/library/archive/documentation/MacOSX/Conceptual/BPSystemStartup/Chapters/CreatingLaunchdJobs.html)
  held an IPv4 socket on 127.0.0.1. A small native adapter used `launch_activate_socket`, verified the address
  and passed descriptor 3 to Logseq Helper. The test copy replaced the ordinary bind in
  [listen](../orchestrator/src/http/orchestrator-http-server/index.ts) with `server.listen({ fd: 3, exclusive: true }, …)`.
  The plugin's first request woke the process. Any connection can wake it, even before authentication. In
  particular [plugin startup](../plugin/src/app/plugin-app.ts) already probes the Orchestrator. Defer
  automatic checks and subscriptions if local-only sessions should leave it asleep.
- **Directory.** A temporary job used `QueueDirectories` with a private folder. Its fixed program was
  Logseq Helper, using `--import` to remove the marker before running the unmodified Orchestrator entry point.
  A first experiment using a dynamic import timed out. Direct entry with the preload worked three times.
  The marker contains no commands or data. Production needs a dedicated directory, safe handling of stale
  markers, and a test of the actual plugin writer. Never place ordinary files in a watched queue.
- **Restart.** Both jobs were also tested twice under a single registration. After the first request the
  test supervisor stopped the isolated process, waited 11 seconds, verified there was no new process, then
  triggered it again. Neither route provides automatic idle shutdown by itself.
- Linux systemd has analogous [socket](https://www.freedesktop.org/software/systemd/man/latest/systemd.socket.html)
  and [path](https://www.freedesktop.org/software/systemd/man/latest/systemd.path.html) units. Neither Linux
  nor Windows was run in this experiment.

### Host capabilities

Dynamic imports of `node:http`, `node:child_process`, `node:worker_threads` and `electron` failed in both
the plugin frame and a fresh module worker. Both lacked `require`, `process`, native messaging and
`TCPServerSocket`. The frame lacked cross-origin isolation and `SharedArrayBuffer`, required by
[WebContainers](https://webcontainers.io/guides/quickstart). A browser-only runtime would still need an
OS process host to launch installed CLIs.

## Follow-up on 20 December 2026

**Offer Start Orchestrator on first use of a feature that needs it. Keep Start at login as a separate choice.**
This is a proposal. The 0.1.153 Install button registers a login service. Updating an existing install should
preserve the user's login choice. A browser-local chat should never trigger Orchestrator startup.

### What worked

- In Logseq Desktop 2.0.4 on macOS, neither the host nor the Logseq AI frame exposed `require` or `process`.
  The frame could reach the desktop file opener and pairing writer. The [window settings](https://github.com/logseq/logseq/blob/2.0.4/src/electron/electron/window.cljs#L49-L54)
  also disable Node in workers. The [shell allowlist](https://github.com/logseq/logseq/blob/2.0.4/src/electron/electron/shell.cljs#L10-L21)
  excludes Node by default. Keep it that way. Logseq runs its own [embedding server](https://github.com/logseq/logseq/blob/2.0.4/src/electron/electron/embedding_server.cljs#L208-L224)
  from the main process. A similar, permission-based plugin API would require support from Logseq.
- An isolated copy of the 0.1.153 release ran with the 0.1.151 start-only app from [52fb902](https://github.com/Satoriq/logseq-agent-harness/tree/52fb902/plugin/scripts).
  The test used macOS `open`, Logseq Helper, a temporary home, private data and a separate configured port.
  The test shell script set the environment and recorded its child PID. The graph CLI was set to
  `/usr/bin/false`, no graphs were writable and no model was called.
  The launcher exited at 669 ms and health succeeded at 1,053 ms. Pairing returned 200. Listing test chats
  returned 401 before authentication and 200 with the token. The server was still healthy two seconds later.
  The harness stopped it with SIGTERM. No login service was installed. This test did not quit Logseq.
- The [Marketplace downloader](https://github.com/logseq/logseq/blob/2.0.4/src/electron/electron/plugin.cljs#L113-L181)
  uses [node-fetch](https://github.com/logseq/logseq/blob/2.0.4/src/electron/electron/utils.cljs#L99-L106) and
  `extract-zip`. In a separate reproduction with the bundled libraries, the 0.1.151 ZIP and extracted app lacked
  quarantine on this Mac. The actual Marketplace UI and fresh machines still need testing. Browser downloads
  have produced Gatekeeper blocks for both the unsigned app and the 0.1.153 Terminal script.
- From the plugin frame, `logseq.Net.request` reached Ollama 0.40.21 at 127.0.0.1. Both `/api/version` and
  `/api/tags` returned 200. Browser fetch of the version failed. No inference or note transfer was tested.
  The [browser-local engine](PLUGIN-ENGINE.md) has since retired direct Ollama access. The desktop
  [request handler](https://github.com/logseq/logseq/blob/2.0.4/src/electron/electron/handler.cljs#L472-L528)
  buffers responses and exposes no redirect policy. The [fetch wrapper](https://github.com/logseq/logseq/blob/2.0.4/src/electron/electron/utils.cljs#L55-L67)
  can use a configured proxy and [node-fetch follows redirects by default](https://github.com/node-fetch/node-fetch#options).
  Before allowing private notes, verify the transport stays on loopback, reject remote models, and exercise the
  existing privacy checks, tool review and cancellation. Use buffered responses for this SDK route.

### What shipped

[Orchestrator service](../plugin/src/app/orchestrator-service/index.ts) coordinates pairing and startup retries.
[Session lifetime](../orchestrator/src/automation/session.ts) accounts for connected clients and active work.
[Replacement checks](../plugin/src/app/orchestrator-service/lifecycle.ts) distinguish a new process from
a healthy old one. The [desktop checklist](TESTING.md#load-the-build-and-connect) covers installation,
restart, fallback and removal.

## Alternative for subscription chat only, 20 December

**A short-lived native helper can run both installed CLIs over pipes.** It needs no Node server, login service
or listening port of its own. It still needs an OS launch mechanism and a way to exchange messages with the
Logseq panel. This is a prototype for interactive provider access. It does not provide the current Orchestrator's
external MCP endpoint, scheduled jobs or security controls.

### Test results

Tested on Apple Silicon with the CLI from the VS Code Insiders Codex extension (0.178.0-alpha.5) and
Claude Code 2.1.317. Timings are single runs. The native programs used Swift Foundation Process and Pipe.

| Test                                                                                             | Result                                                                                                                                                                                                                                                               |
| ------------------------------------------------------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Native app opened by macOS, isolated CLI homes                                                   | A 96 KiB executable initialized Codex app-server over stdio in 36 ms and Claude Code stream-json in 432 ms. Both initialized again in a clean rebuild.                                                                                                               |
| Native app, synthetic files, local mock inference                                                | `codex exec --json` and `claude -p --output-format stream-json` each returned the exact fixture reply. The mock provider alone listened on loopback. No real note was used.                                                                                          |
| Native executable, real Codex                                                                    | Confirmed ChatGPT login through `codex login status`. One approved ephemeral, read-only `codex exec` in an empty directory returned exactly OK and completed in 4,267 ms. No tool actions observed. No API key was passed. This tested access, not the usage ledger. |
| Native executable, real Claude                                                                   | No live prompt authorized. Mock tests used a fake key and local endpoint. They do not verify Claude subscription billing.                                                                                                                                            |
| Codex app-server over WebSocket                                                                  | A temporary authenticated server accepted a native handshake (101). Adding Logseq's browser Origin returned 403 with the same test credential. The live plugin's WebSocket failed.                                                                                   |
| Reverse [MCP sampling](https://modelcontextprotocol.io/specification/2025-11-25/client/sampling) | A temporary MCP server observed Claude advertising roots and elicitation, and Codex advertising elicitation. Neither advertised sampling in the negotiated initialize handshake.                                                                                     |
| CLIs as MCP servers                                                                              | Claude's tools/list exposed agent and file tools, with no ordinary chat endpoint. This Codex build lacks [the removed MCP server](https://developers.openai.com/codex/guides/agents-sdk/).                                                                           |

The live Logseq frame had no Node globals, TCP server socket or Chrome native messaging API. No graph writes
were attempted. The mock app exchanged files with a test harness. No Logseq-to-helper file exchange, CLI
approval loop, streaming UI, Windows or Linux execution, or signing and distribution test was performed here.

## Live desktop results on 18 December

Each run used a temporary copy of the packaged runtime, an isolated home and data directory, a distinct loopback port set in the temporary config, no graph CLI access and no writable graphs. The plugin frame had no user activation. A test supervisor stopped each process after the check or a short deadline. No real graph, credentials, user settings or login services were needed. Timings are individual observations, not a benchmark.

| Launch path                                                      | Time for open to return | Health observed by plugin | Result                                          |
| ---------------------------------------------------------------- | ----------------------: | ------------------------: | ----------------------------------------------- |
| Parent preload, launcher stayed alive                            |               30,048 ms |                 30,063 ms | Independent health probe succeeded after 609 ms |
| Parent preload, launcher exited promptly                         |                   67 ms |                    679 ms | Paired                                          |
| Parent preload, local ZIP unpacked into a path containing spaces |                  476 ms |                  1,087 ms | Paired                                          |
| SDK openPath, same ZIP, existing desktop pairing writer          |                   72 ms |                    682 ms | Paired                                          |
| SDK openPath and Net.request only, no parent access              |                   68 ms |                    884 ms | Healthy, unverified pairing rejected            |

A short-lived launcher should detach the server with standard streams redirected and exit. Waiting for the launcher to finish can delay the panel even when the server is ready. The existing installer already polls independently in [OrchestratorService](../plugin/src/app/orchestrator-service/index.ts).

### Authentication

The live frame generated a random one-time secret. The existing desktop `writeFileBytes` method wrote only its SHA-256 digest to the temporary Orchestrator's pairing request file. Unauthenticated chat listing returned 401. Pairing returned 200, authenticated chat listing returned 200 and replay returned 403. No tokens were printed or saved in plugin settings. `logseq.Net.request` reached the health endpoint. No SDK-only writer for the required package-relative proof file was established. SDK FileStorage uses separate storage.

Use the configured port. A different `--port` disables pairing in [start-command.ts](../orchestrator/src/cli/start-command.ts). Never grant a token merely because a caller can reach localhost.

## Other options checked

- The iframe and parent window lacked Node globals. A live Web Worker also reported undefined for require and process. Electron utilityProcess requires main-process support. Browser JS or WebAssembly alone cannot run the existing host CLI providers.
- SDK calls to App.spawn and App.runCli returned missing-method errors. The desktop doAction stat call worked. A Node version request via desktop runCli returned a null value. That response alone is inconclusive. Node is outside Logseq’s default command allowlist. No permissions changed.
- Launch Services mapped .ts and .sh to VS Code Insiders, .js to Brave, and .command, an extensionless script and a bare native executable to Terminal. These were association queries, not execution tests. A Node single executable would still need a suitable background launch mechanism.
- A custom protocol, login agent or local HTTP bootstrap requires prior registration or an already running process. A plugin-only browser engine remains an option for browser-local models.
- Windows and Linux were reviewed from source only. Windows has a runtime finder and orchestrator.ps1. Linux has Logseq runtime discovery and a setup URL handler that writes desktop registration files. Neither has been verified for silent first launch here.
- A local ZIP round trip preserved executable permissions. Gatekeeper separately rejected the unsigned probe with “no usable signature”. A downloaded Marketplace release, signing, notarization, permission prompts, lifecycle after quitting Logseq and simultaneous windows remain untested. Do not remove quarantine or disable Gatekeeper. Test the actual distribution path before promising unattended launch.

## References

[Logseq SDK declarations](https://github.com/logseq/logseq/blob/master/libs/src/LSPlugin.ts) · [Logseq command policy](https://github.com/logseq/logseq/blob/master/src/electron/electron/shell.cljs) · [Electron runtime variables](https://www.electronjs.org/docs/latest/api/environment-variables) · [Electron shell](https://www.electronjs.org/docs/latest/api/shell) · [Electron workers](https://www.electronjs.org/docs/latest/tutorial/multithreading) · [Electron utility processes](https://www.electronjs.org/docs/latest/api/utility-process) · [Apple distribution checks](https://support.apple.com/en-us/102445)
