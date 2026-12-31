# Logseq AI shared core

Browser-safe source shared by the Orchestrator (`../orchestrator`) and the plugin's browser-local engine
(`../plugin/src/engine`). It holds the rules both engines must apply identically: privacy, banned
words, approval cards, tool contracts, graph-read rendering and write-text validation.

Its minimal package metadata only declares ESM for Node type checking. It has no workspace, scripts,
dependencies, lockfile or runtime installation.

## Rules

- No Node built-ins, `process` or `Buffer`, and no assumptions about a filesystem, shell, SQLite,
  browser storage or a Logseq global. `orchestrator/test/core-boundary.test.ts` enforces this.
- Runtime-specific work goes behind the ports in `src/contracts/` (graph, storage, runtime, provider,
  audit, tool), which each engine implements.
- Run `npm run test:core` from the repository root for shared tests. Check behavior in both
  engines with the Orchestrator tests and the plugin’s `core-*.test.ts` tests.
- The plugin bundles whatever core source it imports. `plugin/scripts/stage-orchestrator.mjs` copies this
  folder to `plugin/core/` because the staged Orchestrator imports it directly.

## Layout

| Folder                                                        | What it owns                                                                                                                                                                                                                                                                                                      |
| ------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `src/contracts/`                                              | Ports and shared shapes: `GraphPort`, storage and lock, runtime identity/digest, provider catalog and lifecycle events, approval cards, audit receipts, tools, the browser engine's privacy snapshot, the Orchestrator event contract and its parser, and the chat, settings, Codex, API-key and Inbox wire types |
| `src/policy/`                                                 | Privacy rule grammar, the fail-closed visibility policy, Local/Cloud/None list normalization, hidden-reference redaction, banned-word matching                                                                                                                                                                    |
| `src/approvals/`                                              | `ApprovalQueue` (card state machine with injected clock, IDs and events) and `ContentReview` (banned-word review)                                                                                                                                                                                                 |
| `src/tools/`                                                  | Tool contracts, `ToolRunner`, the privacy-filtered read-tool catalog and rendering, editor navigation tools, write-text and property-write helpers                                                                                                                                                                |
| `src/graph/`                                                  | Normalized graph entities, EDN serialization, property grammar, query helpers, and `SdkGraphPort` (reads through Logseq's `DB.datascriptQuery`)                                                                                                                                                                   |
| `src/rag/`                                                    | The contextual chunker used by the browser note index                                                                                                                                                                                                                                                             |
| `src/prompts/`, `src/memory/`                                 | Custom-instruction and rule-override normalizers, memory-page parsing and prompt framing                                                                                                                                                                                                                          |
| `src/skills/`                                                 | The "AI skills" page: listing it, reading picked skills under the privacy rules, and their prompt framing                                                                                                                                                                                                         |
| `src/projects/`                                               | The "AI Projects" page: listing it, project membership, privacy-filtered briefs, project and field instructions, prompt framing and decision history                                                                                                                                                              |
| `src/jobs/`                                                   | Jobs that start by themselves: checking their settings, the next run in local time, the rules for notes that start them, `condition/`, the interpreter for conditions that a model writes, and `task-jobs.ts`, which tasks with `#job` count                                                                      |
| `src/goals/`, `src/journal/`, `src/arguments/`, `src/pinned/` | The "AI Goals" page, weeks and months of the journal with their summaries, links that support or oppose a claim, and answers split into sentences with their sources                                                                                                                                              |
| `src/import/`                                                 | Turns transcripts and Markdown documents into outlines whose text can't act in Logseq                                                                                                                                                                                                                             |
| `src/observability/`                                          | Content-free turn traces                                                                                                                                                                                                                                                                                          |
| `src/shared/`                                                 | Small string helpers and local-model context math                                                                                                                                                                                                                                                                 |

[Paused features](src/contracts/paused-features.ts) disables journal summaries, pinned answers
and raw graph tools. The shared code remains available for existing data and tests.

The Orchestrator reaches most of this through thin compatibility modules under `orchestrator/src/` (for example
`orchestrator/src/policy/privacy-rules/index.ts`), so its import paths stayed stable while code moved here.
