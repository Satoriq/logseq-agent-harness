# Orchestrator source layout

The orchestrator is organized by responsibility. `application/orchestrator-runtime/` is the composition root and
`bin/logseq-ai-orchestrator.ts` the thin command-line entry point over the commands in `cli/`. A module with a separate type surface is
a folder with `index.ts` and `types.ts`; a single-purpose module is one file.

- `configuration/connected-window/` remembers the one Logseq window that the Orchestrator works for, its graph, and
  whether that graph's privacy lists have arrived.
- `configuration/` holds `config.json` loading (`orchestrator-configuration/`, including the
  data-folder paths; `ORCHESTRATOR_VERSION` is in `core/src/contracts/orchestrator-version.ts`) and panel-controlled `settings.json` (`orchestrator-settings/`). `security/`
  owns the system's password store for API keys (Keychain, `secret-tool`, Windows DPAPI; on Linux and Windows a plain 0600 file when that fails) and the scoped bearer tokens.
- `chats/`, `approvals/`, `memory/` and `prompts/` own durable conversation state and the AI's
  context: transcripts and per-turn event logs, the turn runner, attached-page context, saving a
  chat to a page, write-approval cards, banned-word review, custom instructions and the memory page.
  [Chat memory](memory/chat-memory/) handles saved transcripts, audiences and recall. See the
  [memory guide](../../docs/GUIDE.md#memory-and-saved-chats) for separate saving and reading controls.
- `chats/turn-runner/picked-skills.ts` reads the skills picked for a message, and `chat-project.ts` the project of the chat.
  Both refuse one they can't use. A project is sent again only after it changed.
- `projects/` scopes Claude Code and Codex connections to projects, imports files and generates meeting notes. `investigations/` reads many notes for one
  question in steps that survive a restart. Its files hold ids and fingerprints, never note text.
- [Paused features](../../core/src/contracts/paused-features.ts) keeps `pinned-answers/`,
  `journal-summaries/` and raw graph tools disabled. Existing data stays in place.

- `chats/planner/` lets a separate agent of the chat's model plan a message with read tools only, before the work starts.
- `chats/kraken/` runs a second, read-only agent that follows links, and searches the web when allowed, before the chat answers (search modes with the search agent on, such as Kraken).
- `providers/search-advice.ts` tells the model the search settings that code can't enforce, such as the fewest searches.
- `automation/` owns login services on macOS, Windows and Linux, the `@ai` graph-request worker, `jobs/` (work that starts at a time or from a note; its
  instructions live only in the data folder, its task in Logseq can pause and move it; `jobs/task-jobs/` runs the user's own tasks with the tag `#job`), `unattended-turn.ts` (what both share), and `microphone-launcher/`, which
  runs `../scripts/make-logseq-launcher-macos.sh` to build the macOS "Logseq + Mic" launcher and put it in the
  Dock in Logseq's place (the panel's one-click fix for Logseq's missing microphone entitlement), and `helper-app/`,
  which downloads the pinned Electron release (`electron-manifest.ts`, from `plugin/scripts/pin-electron.mjs`), checks
  its SHA-256 and every path in the zip, and builds the Logseq AI helper app with the loader `../scripts/helper-loader.cjs`.
  `helper-app/helper-supervisor.ts` starts that app, follows it through its event stream and restarts it after a crash;
  the app's own token (scope `helper`) reaches only `HELPER_SCOPE_ROUTES` in `http/routes/api-router.ts`.
- `graph/`, `policy/` and `tools/` form the trusted graph-access boundary: CLI reads, the privacy
  filter, banned words, and the read, write, advanced, editor and consult tools. `tools/logseq-cli/` runs the command and,
  for fixed queries, asks Logseq's local graph server directly (`graph-server-reads.ts`). Privacy checks and
  approval-gated writes stay here.
- `rag/` has no index. Semantic search is answered by the panel's browser index
  (`panel-note-search.ts`); `note-sources.ts` re-reads the returned block refs through the asking
  model's privacy view, and `past-chat-sources.ts` does so for saved chats.
- `tools/graph-write-tools/` has one file per tool family. They share `approval-flow.ts` (the card and the
  auto-approve decision), `visible-notes.ts` (what the model may touch) and `graph-writer.ts` (the CLI writes).
- `providers/`, `mcp/` and `http/` adapt the model clients (Claude CLI, Codex CLI, Ollama, API
  providers, echo for tests), the MCP endpoint and stdio adapter for connected apps, and the
  authenticated local HTTP API. Provider contracts live in `provider-types.ts`; model selection and
  validation in `provider-utils.ts`; API protocol shapes and SSE mechanics in
  `api-protocol-types.ts` and `api-stream-utils.ts`. In `http/`, `orchestrator-http-server/request-handler.ts` checks
  the origin and token, and `routes/` has one file per group of endpoints behind `api-router.ts`.
- `mcp/connected-apps/` is what the settings page shows and changes: which apps use the Orchestrator, with which graphs, and how each connection is. `mcp/client-connections/` writes their config files and tokens, one entry and one token for each app and graph, and `mcp/chatgpt-tunnel/` installs OpenAI's tunnel program (pinned in `tunnel-client-manifest.ts`, from `plugin/scripts/pin-tunnel-client.mjs`) and keeps it running for ChatGPT's site. `mcp/server-connections/` is the other direction: MCP servers the user
  connected, over HTTP only, and `mcp/server-sign-in/` signs in to them (OAuth) through the user's browser. `tools/mcp-server-tools/` offers them to chats and puts every call on a card. It waits for an answer unless the user allowed the server for that chat.
- `runtime/pinned-archive/` downloads a pinned release zip, checks its size, SHA-256 and paths, and unpacks it, for the helper app and the tunnel program.
- `diagnostics/`, `observability/` and `runtime/` cover `doctor` and provider checks, the audit log,
  logging and turn traces, minimal child-process environments and temporary per-turn files.
  `shared/` holds tiny dependency-free helpers.

Shared, browser-safe logic lives in `../../core/src/`. Several modules here (privacy rules and
policy, redaction, approval queue, content review, tool contracts, graph-read rendering) are thin
compatibility re-exports of that code; change the core version, not the wrapper.

The built-in prompt is the runtime asset at `../prompts/orchestrator-system-prompt.md`, intentionally
outside `src/`. It is the default system prompt. `companion-and-tasks-mode.md` and `task-assistant-mode.md`
beside it hold only the opening and the one section that differ; `prompts/system-prompts.ts` puts them into the
default prompt. Keep the headings it looks for: the Orchestrator refuses to start without them. New modules use a descriptive noun for the domain plus a role suffix when needed (for
example `graph-read-tools.ts` or `provider-types.ts`).
