# Future improvements

For shipped features see [search and sources](GUIDE.md#search-scope-and-sources),
[skills](GUIDE.md#using-skills) and [jobs](GUIDE.md#jobs-and-tasks). This page tracks proposals
and the conditions for revisiting paused features.

## Multi-window support

Today one Orchestrator works with one Logseq window and its graph. It moves to the window where the user opens the panel or the
Logseq AI app. A connected app's request for a graph in another window is refused with the reason.

The goal is that two graphs in two windows answer at the same time, for the panel, the Logseq AI app and the connected apps.
The likely way is a separate Orchestrator for each window.

- **Finding the right one:** all windows share one port and one login service now. Each Orchestrator needs its own port, and
  one starting point has to know which graph is where. An adapter started as `logseq-Demo` asks it for the Orchestrator that has Demo.
- **One owner per graph:** two windows can show the same graph. Only one Orchestrator may answer for it, or a change could be
  proposed or made twice.
- **Shared data:** chats, settings, privacy lists, keys, approvals and the audit log are files that one process writes.
  Two processes would overwrite each other. Split them by graph, or keep one process that writes them.
- **Background work:** jobs, `@ai` and daily checks must run once for each graph, not once for each Orchestrator.
- **Resources:** each Orchestrator is a Node process with its own `logseq` CLI calls. Measure memory and the CLI's answer times
  with two graphs first, because the CLI already times out on an overloaded computer.
- **The other way:** one Orchestrator that keeps the state of several windows, with a graph for each request. It avoids the
  ports and the shared files, but every place that reads "the current graph" has to change. Compare both before building.
- **Test:** privacy lists never cross between graphs, a request reaches only its own graph, and closing one window leaves
  the other working.

## Privacy-filtered database queries

The plugin already checks access when reading blocks, tasks, page outlines and property values. Add a structured query tool for questions like “How many experiments failed per month, grouped by method?”

- Accept a small validated set of filters, groupings and aggregate functions. Compile them to fixed local queries. Keep raw Datalog and the native endpoint out of model access.
- Check the current model's permissions, page and ancestor rules, property definitions, references, app exclusions and text restrictions before grouping. Count only visible rows. A hidden category must leave no label, count or hint in the response.
- Report the counting unit, date field, scope and whether the scan finished. Test a visible-only graph against the same graph with hidden rows added. The answers should be identical.

## Pinned answers and journal summaries (built, paused)

Both are disabled in [the feature flags](../core/src/contracts/paused-features.ts). The code, the
tests, the saved pins and the page "AI Journal Summaries" stay. While they are paused, no button, badge, tool or daily work
of theirs runs, so no model is asked for them.

- **Pinned answers:** a pin on a reply keeps its text with the source notes of each sentence. A daily check marks sentences
  whose sources were changed or deleted, and asks a model whether newer notes disagree.
- **Journal summaries:** each finished week and month of journals becomes one line with links to its notes on the page
  "AI Journal Summaries". The tool `journal_summaries` reads them.

Before re-enabling either feature, explain the model cost of daily checks in the panel and
evaluate the results over a week. Run the Orchestrator and UI suites with the relevant feature
enabled, including the cases skipped while paused.

## Newer notes about project decisions (built, paused)

“Look for newer notes…” searches the local project index for notes written after a confirmed decision that relate
to the decision or its assumptions. The project card also checks the latest decision when you return to a project.
Both searches are paused by `PAUSED_FEATURES.projectNewerNotes`.

Before restoring them, check how often the results give a reason to revisit a decision and whether the automatic
search is useful enough to run every time a project opens.

## Raw graph tools (built, paused)

`query_graph` and `show_graph_tree` read the graph without the privacy rules. They are switched off in
`core/src/contracts/paused-features.ts` (`rawGraphTools`) at the user's request (2026-12-25), also for a graph where an old
setting had turned them on. The privacy-filtered queries above are the safer way to bring this back.

## Automatic skill creation

Explore automatic skill creation by Codex and Claude Code. The existing [skill picker](GUIDE.md#using-skills) lets the user create and select skills.

## Drill-down

Click **March · 7 failed experiments** to see the seven contributing records, the filters used, and links to the exact blocks. Reapply the same query and current permissions on click. If the graph changed, show the new count and explain the difference. Avoid storing a second copy of the note text.
