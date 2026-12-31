# Floating chat and the helper app

The panel can float inside Logseq, open in a Logseq-owned window or run in the optional Electron helper.
The helper gives the chat its own microphone permission, tray icon and system-wide shortcuts.
See the [user guide](GUIDE.md#the-logseq-ai-app) for setup and the [helper source map](../helper/README.md)
for process boundaries.

## Design decisions

The original December 2026 phases below identify the components referenced in the source.

| Phase | Responsibility                                                                            | Why it matters                                                                                                                                                         |
| ----- | ----------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1     | [Logseq pop-out](../plugin/src/app/popout-mount/index.ts)                                 | Uses Logseq’s window and copies theme and bounds. It closes with Logseq. No helper installation is required.                                                           |
| 2     | [Orchestrator installer](../orchestrator/src/automation/helper-app/)                      | Verifies a pinned Electron archive and builds the app in the user’s account. The loader reads the plugin’s built helper so a panel update can reuse the installed app. |
| 3     | [Electron main process](../helper/src/main/)                                              | Owns the window, tray, global shortcuts and the local scheme. The sandboxed renderer gets a fixed [preload API](../helper/src/preload/index.ts).                       |
| 4     | [Orchestrator supervisor](../orchestrator/src/automation/helper-app/helper-supervisor.ts) | Follows the helper event stream, manages restarts and distinguishes a deliberate quit from a crash.                                                                    |
| 5     | [Renderer](../helper/src/renderer/helper-panel.ts)                                        | Reuses the panel with Orchestrator models and a separate speech worker. Semantic searches still need Logseq open on the same graph.                                    |
| 6     | [Settings card](../plugin/src/settings/helper-app-card/)                                  | Installs, checks and removes the app. [Keyboard shortcuts](../plugin/src/settings/keyboard-card/) controls the two global shortcuts and the optional voice sequence.   |
| 7     | [Packaging](../plugin/webpack.helper.config.js)                                           | The plugin build produces the helper bundles. Installation uses platform-specific Electron layouts. Test each OS separately.                                           |

## Boundaries to preserve

- The helper renderer runs with context isolation and no Node integration. Keep navigation, IPC,
  microphone and clipboard permissions restricted to the intended window and origin.
- [Helper route scope](../orchestrator/src/http/routes/api-router.ts) includes chat, review, job, Inbox,
  diagnostic and selected read operations. API key management, privacy changes, login startup
  and installation stay with the Logseq panel.
- The user’s [shortcut combination](../helper/src/renderer/shortcut-combination.ts) can open the app,
  record, stop, send and hide it. Check the timeout and initial window state before changing this flow.
- For release checks, verify the [desktop scenarios](TESTING.md#mentions-jobs-voice-and-diagnostics)
  and the helper install, archive validation and supervision tests. The [decisions log](PLAN.md)
  preserves the original window experiments and platform tradeoffs.
