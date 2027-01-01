# Logseq AI developer handoff

Logseq AI targets **Logseq Desktop with a DB graph**. The panel runs in Logseq’s document. A chat
can use the browser-local engine or the optional Orchestrator. The helper app reuses the panel with Orchestrator
models. Start with the [user guide](GUIDE.md) for settings and the [testing guide](TESTING.md)
for commands and manual checks.

| If you need to…                             | Start here                                                                                              |
| ------------------------------------------- | ------------------------------------------------------------------------------------------------------- |
| Trace startup, a chat turn or a graph write | [Runtime map](#runtime-map) and [privacy and writes](#privacy-and-writes)                               |
| Diagnose a local failure                    | [Local diagnostics](#local-diagnostics) and [desktop observations](#7-desktop-observations)             |
| Change the code                             | [Standards](CODE-STANDARDS.md), [limits](PROJECT-LIMITS.md) and the source maps below                   |
| Package a release                           | [Marketplace submission](../marketplace/SUBMISSION.md)                                                  |
| Check a decision or a previous regression   | [Dated decisions](PLAN.md), [privacy review](PRIVACY-REVIEW.md) and [research](#research-and-open-work) |

This repository is public. Keep real graph data, usernames, paths, transcripts, credentials and
unredacted diagnostics out of commits and reports. Confirm **Demo** before any test write.

## Runtime map

| Component                                     | Entry points and ownership                                                                                                                                                                                                                                 |
| --------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| [Plugin](../plugin/src/README.md)             | [Plugin entry](../plugin/src/app/plugin-entry.ts) waits for terms acceptance before registering commands, settings and graph listeners. [PluginApp](../plugin/src/app/plugin-app.ts) mounts the panel, checks the Orchestrator and starts synchronization. |
| [Browser-local engine](PLUGIN-ENGINE.md)      | WebGPU chat, speech and indexing run in workers. The engine uses Logseq SDK ports, per-graph storage and reviewed writes.                                                                                                                                  |
| [Orchestrator](../orchestrator/src/README.md) | [CLI](../orchestrator/bin/logseq-ai-orchestrator.ts) → [runtime](../orchestrator/src/application/orchestrator-runtime/index.ts) → authenticated HTTP and SSE, providers, graph tools and background work. Runs TypeScript directly on Node 24+.            |
| [Core](../core/README.md)                     | Browser-safe contracts, privacy, approvals, graph rendering, validation and project rules shared across runtimes. Change shared behavior here.                                                                                                             |
| [Helper](../helper/README.md)                 | An optional Electron window with its own microphone permission, shortcuts and scoped Orchestrator token. It has no Logseq SDK or note index.                                                                                                               |

Develop with Node 26+. The [plugin build](../plugin/package.json) stages `orchestrator/` and `core/` into
`plugin/orchestrator/` and `plugin/core/` and builds `plugin/helper/`. Edit the source roots. Staging also
copies PDFium’s JS, WASM and notices from the plugin dependencies. A packaged Orchestrator needs no npm install.

### Startup and provider calls

The plugin checks a running Orchestrator on load. **Start** launches a session. **Install** registers startup
at login. An update can replace a verified, idle Orchestrator from the same plugin directory. See
[launcher scripts](../plugin/scripts/README.md) and [Codex sessions](CODEX-AND-STARTUP.md).
A restart interrupts replies. Continue waits are saved with the chat and resume.

1. The composer prepares a message in the active tab. Crossing engines creates a new chat from
   conversation text. Sharing earlier messages with another provider has its own consent checks.
2. The [Orchestrator client](../plugin/src/transport/orchestrator-client/index.ts) sends the request.
   The [router](../orchestrator/src/http/routes/api-router.ts) checks route scope. The
   [turn runner](../orchestrator/src/chats/turn-runner/index.ts) queues messages per chat, checks the graph
   and provider, and prepares context, permissions and tool choices.
3. The [built-in prompt](../orchestrator/prompts/orchestrator-system-prompt.md) is a runtime asset. It is the default of three
   that the user picks from, **Thinking companion**. The other two replace its opening and its section
   “Thinking together”: [system prompts](../orchestrator/src/prompts/system-prompts.ts) puts them together, so
   every other rule stands in one file. The choice is `systemPrompt` in `settings.json`.
   [Project rules](../orchestrator/src/prompts/project-rules.ts) apply to project chats. Instructions,
   memory, skills, attachments and mode-specific prompts depend on the request. Tool descriptions
   explain argument semantics. Enforce restrictions in code even if the prompt changes.
4. Claude and Codex use a turn-scoped `lsq` MCP session. API providers and Ollama use the Orchestrator tool
   loop. Claude’s [delegate tool list](../orchestrator/src/providers/claude-cli-provider/claude-arguments.ts)
   excludes main-chat actions and personal memory tools. Codex’s own subagents are off; the Orchestrator tool
   `ask_logseq_assistant` runs [a second Codex process](../orchestrator/src/providers/codex-cli-provider/codex-subagent.ts)
   with the same prompt and limits. [Message review](../orchestrator/src/providers/claude-cli-provider/agent-message-review.ts)
   checks the recipient against the initiating session’s subagent files. Claude Code asks for it through
   the hidden MCP tool `tool_permission`, which also answers for web pages. Messages from other Claude
   sessions are refused with `crossSessionInbound`. Workflow agents have
   [separate limitations](../README.md#ultracode-experimental).
5. Normal Orchestrator chats search on demand. `search_blocks` runs word search. `search_knowledge` asks
   the plugin on the same graph for references. [NoteSources](../orchestrator/src/rag/note-sources.ts)
   rereads the live blocks under the caller’s policy and reuses page reads only within that render.
   [Past chats](../orchestrator/src/rag/past-chat-sources.ts) come to panel chats and to apps on a whole graph.
   A search of one project and an app that is tied to one get only that project's chats. The user's switches decide for
   `@ai`, jobs and browser-local models. [One file](../core/src/tools/past-chat-access.ts) decides
   this, and [app rights](../orchestrator/src/mcp/mcp-endpoint/app-rights.ts) say what each connected app may use.
   Summaries and the user's messages rank with the notes, and the AI's answers come last, from an index of their own.
   Word search works without WebGPU.

**Modes.** `/plan` is read-only with web search off. `/goal` can run multiple passes. Both skip Kraken.
[Continue](GUIDE.md#continue-mode) manages usage limits, optional provider handoff and completion checks. Its loop is in
[`continue-mode/`](../orchestrator/src/chats/turn-runner/continue-mode/), and what the second provider gets in
[`handoff.ts`](../orchestrator/src/chats/turn-runner/handoff.ts). Who checks an answer, and what happens when that model can't,
is in [`answer-check.ts`](../orchestrator/src/chats/turn-runner/continue-mode/answer-check.ts).
[Kraken](../orchestrator/src/chats/kraken/) runs a separate read-only investigation before a normal reply, in every chat whose
search settings have the agent on.

**Search settings.** The Search button writes `options.search` on the tab: a mode id and a full copy of its
[settings](../core/src/contracts/search-settings.ts). It travels with each message and is stored with the chat, so changing a
mode later leaves started chats alone. A message without it (jobs, `@ai`, older chats) searches as Normal.
[Modes](../plugin/src/settings/search-modes/) are one plugin setting, `prefSearchModes`; the two built-in ones are built from
the settings page each time. Sizes of results are held in the search
tools. Passes, rephrasings and the minimums (searches, link levels, web numbers) are only
[told to the model](../orchestrator/src/providers/search-advice.ts).

### Background work

- [Mentions](../plugin/src/app/ai-mentions.ts) route `@ai` to the selected engine. Claude and Codex quick
  replies receive just the question without tools. Other Orchestrator models can receive automatic search
  matches. Browser-local replies use filtered page context and insert inert text. Check the active
  graph and request text again before posting. The configured AI tag and previous tag names help
  prevent loops.
- [Jobs](../orchestrator/src/automation/jobs/) run scheduled and note-triggered work. The plugin reports
  settled edits. [Custom conditions](../core/src/jobs/condition/) run in the local interpreter.
  Tasks tagged `#job` start at **Doing**. Their per-graph settings control model, web, writes, reply
  placement and daily runs. Scheduled jobs and tagged tasks share execution capacity.
- [Projects](PROJECTS-PLAN.md) bring together field instructions, page membership, imports, saved
  conversations, app access and resumable investigations.
- [Chat memory](MEMORY-REFACTORING.md) can archive finished Orchestrator chats, suggest personal memories
  and propose compaction. An archive write is separate from an ordinary change card.
- [Paused features](../core/src/contracts/paused-features.ts) keep pinned answers, journal summaries
  and raw graph tools disabled. Existing data and source files remain. See the [backlog](FUTURE-IMPROVEMENTS.md).

## Privacy and writes

- [Privacy rules](../core/src/policy/privacy-policy.ts) combine graph marks, ancestors, tag inheritance,
  hiding rules and allowlists. Unreadable ancestry can hide a result. A parent tag can tighten
  visibility but cannot extend a cloud allowlist. Check the graph’s actual `#private` rule.
- The Orchestrator works for [one Logseq window](../orchestrator/src/configuration/connected-window/index.ts) and its graph. Every
  request names its window ([plugin side](../plugin/src/app/orchestrator-window.ts)), and the [router](../orchestrator/src/http/routes/window-routes.ts)
  refuses the others with 423. The Orchestrator moves when the plugin opens the [panel](../plugin/src/app/panel-host.ts) (`onOpenHere`)
  or the [app](../plugin/src/app/helper-app-link.ts) in a window, or when the user picks a window in the service card (`moveTo`). A panel that is only rebuilt must not move it, or two windows would take it from each other forever. Nothing else moves the graph. The [graph guard](../orchestrator/src/tools/graph-read-tools.ts)
  refuses reads and changes until the window has sent the privacy lists of the graph it shows.
- [Panel sync](../plugin/src/app/orchestrator-privacy-sync.ts) shares the active graph’s rules and banned
  words with the Orchestrator. [Message review](../orchestrator/src/chats/turn-runner/message-review.ts) checks
  chat instructions, attachments and note-derived requests. Directly typed chat text goes through as
  entered. Images and scanned PDF pages have [review limitations](../README.md#privacy-data-and-control).
- The Orchestrator uses the Logseq CLI and, for fixed reads, its local graph server. The
  [graph root](../orchestrator/src/graph/graph-root.ts) distinguishes same-named graphs in different folders.
  The saved privacy lists and `writeGraphs` still use names. Verify both folder and graph before writes.
- [Graph setup](../orchestrator/src/application/orchestrator-runtime/graph-factory.ts) initially enables discovered
  graphs for Orchestrator writes. A saved write-graph choice in `privacy.json` overrides the configuration
  fallback. [Approval flow](../orchestrator/src/tools/graph-write-tools/approval-flow.ts) checks the target,
  permissions and warnings. Panel, app, mention and job permissions are distinct. Browser-local chat
  tools always require a review card.
- A local model writing text where cloud models can read it triggers the [cloud reader warning](../core/src/policy/cloud-readers.ts).
  Allowing it for a chat suppresses that warning for the session. Ordinary approval rules still apply.
  Review new text-writing tools against both engines’ guards.
- Each graph is a server of its own in an external client, named by
  [server-name.ts](../orchestrator/src/mcp/client-connections/server-name.ts) (`logseq-Demo`), with its own token. The
  [graph guard](../orchestrator/src/tools/graph-read-tools.ts) (`runOnlyIn`) refuses every read and change of such a request while
  another graph is open. Clients connect through the [stdio adapter](../orchestrator/src/mcp/stdio-adapter/index.ts)
  and `POST http://127.0.0.1:47615/mcp` by default. The adapter reads client credentials locally.
  Logseq Desktop’s separate endpoint on port 12315 bypasses this filtering. Outbound MCP calls to
  other services have their own [review and consent](GUIDE.md#helpers-and-tools).

## Configuration and storage

[Orchestrator configuration](../orchestrator/src/configuration/orchestrator-configuration/index.ts) defines the data
paths and defaults. [Parsers](../orchestrator/src/configuration/orchestrator-configuration/config-parsers.ts)
validate `config.json`. Use an absolute executable path for custom CLI installations. Settings changed
in the panel also have their own [store](../orchestrator/src/configuration/orchestrator-settings/index.ts).

| Location                                                                                                                                                       | Contents                                                                                                        |
| -------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------- |
| `~/Library/Application Support/logseq-ai/` on macOS, `~/.local/share/logseq-ai/` otherwise                                                                     | Default Orchestrator data directory. `LOGSEQ_AI_DATA_DIR` overrides it.                                         |
| `config.json`, `settings.json`, `privacy.json`                                                                                                                 | Orchestrator startup configuration, panel-controlled settings and per-graph access.                             |
| `secrets/` and system credential storage                                                                                                                       | Panel and client credentials, project tokens and provider secrets. Never share these.                           |
| `chats/`, `instructions.md`, `rules.md`, `rules-companion-and-tasks.md`, `rules-tasks.md`, `chat-memory.json`, `memory-suggestions.json`, `memory-backup.json` | Conversation and memory state. These files may contain private text.                                            |
| `jobs.json`, `scheduled-jobs.json`, `task-jobs.json`, `imports.json`, `investigations/`                                                                        | Background work, imports and checkpoints.                                                                       |
| `logs/`, `audit.jsonl`, `traces.jsonl`, `run/`                                                                                                                 | Diagnostics, audit receipts, timing data and sensitive runtime files.                                           |
| `~/.logseq/storages/logseq-agent-harness/`                                                                                                                     | Plugin storage including browser-local state, privacy snapshots, search indexes, terms acceptance and warnings. |

## Local diagnostics

1. Open **Plugin settings → Orchestrator service → Open Error logs** or read `logs/Errors.md` under the Orchestrator
   data directory. Match the local time to UTC. Check the Orchestrator version, failed turn steps, CLI attempts,
   worker counts and graph discovery fallback. The file drops older entries at 50 MB.
2. For setup problems check [platform logs](GUIDE.md#starting-the-orchestrator). For panel warnings see
   [warning diagnostics](GUIDE.md#warning-diagnostics). Keep only the redacted excerpt needed for a report.
3. Compare the running versions against [Orchestrator](../core/src/contracts/orchestrator-version.ts),
   [panel](../plugin/src/metadata/panel-version.ts) and [plugin](../plugin/package.json).
   Check the plugin’s `?__v__=` in [index.html](../plugin/index.html) when Logseq loads an old bundle.
4. For local desktop debugging, a Logseq process launched with `--remote-debugging-port=9223` exposes
   `http://127.0.0.1:9223/json/version`. Recheck after a restart. The CLI can target a different graph
   from the visible window. Confirm **Demo** in the app and specify `-g "Demo"` for CLI work.

## 7. Desktop observations

These version-specific findings explain checks that may otherwise look redundant.

- **Logseq DB CLI 2.0.2.** Commands against a closed graph could start another worker. Check
  `logseq server list` first. Pass `--key=value` for values starting with a dash. Plain `--content`
  does not apply a tag. Resolve property identifiers per graph. Text properties can be separate blocks.
  The removal response could list nonexistent IDs as deleted. Verify the result. CLI block deletion
  bypassed the recycle bin.
- **Logseq Desktop 2.0.4.** Batch insertion could store links without real references. The SDK writer
  saves affected lines again with `updateBlock`. Check link resolution after an SDK upgrade.
  Custom settings cards depend on Logseq’s heading DOM. If a card vanishes, check the selectors
  before assuming the policy disappeared.
- **Browser APIs.** A December 2026 probe of built-in AI and speech recognition coincided with an
  unresponsive desktop. The cause was inconclusive. Keep [the browser API guard](../plugin/test/banned-browser-apis.test.ts)
  in place. Voice input uses the plugin’s own worker.
- **Desktop setup.** The [macOS measurements](ORCHESTRATOR-STARTUP-TESTS.md) used a live Logseq desktop.
  [CI](../.github/workflows/ci.yml) exercises installation and removal on Windows and Linux, Linux
  setup links, and macOS launcher and login handover tests. These checks do not establish full GUI,
  GPU, voice or helper behavior on every platform.

## Research and open work

The [backlog](FUTURE-IMPROVEMENTS.md) lists outstanding product proposals. [Refactoring notes](REFACTORING-PLAN.md)
cover remaining tooling work. The [desktop checklist](TESTING.md#desktop-checks) covers integration
checks that need a real host, including tag inheritance, SDK links, project instructions and model behavior.

The following reports preserve measurements and design alternatives from the versions they studied.

- [Graph capabilities and agent workflows](AGENT-FEATURES-RESEARCH.md)
- [Agent tools and evaluation](HARNESS-RESEARCH.md)
- [Retrieval and analysis](AGENT-IMPROVEMENT-RESEARCH.md) and [investigation design](LOGSEQ-AGENT-RESEARCH.md)
- [Memory comparisons](MEMORY-RESEARCH.md) and [journal workflows](SECOND-BRAIN-RESEARCH.md)
- [Loops that work until a task is done](CONTINUE-RESEARCH.md)
- [Worked example and offline probes](research/WORKFLOW-LAB.md)
