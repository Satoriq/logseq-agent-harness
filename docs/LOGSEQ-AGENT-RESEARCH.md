# From finding notes to testing ideas in Logseq

Research and product proposal · 21 December 2026 · Logseq DB desktop

**Build “Investigate this page” first.** Start from the page or selected block, reconstruct what happened, show the evidence for each important claim, and let the user challenge it. End with a decision, an open question, or one experiment the user can review. When they return, show what changed.

The best starting question is **“Why did I put this project on hold, and has anything changed enough to try again?”** It tests almost everything a good personal assistant should do. The project page may be empty. The reason may be under a journal backlink. A later experiment may invalidate one assumption while an old conversation still repeats it. The user needs a judgment they can inspect and revise.

[Try the worked example and prompts](research/WORKFLOW-LAB.md) · [Run five offline checks](research/logseq-agent-probes.mjs) · [Jump to the build order](#8-build-order-and-release-tests)

### Read by topic

[1. Agent harness and workflow](#1-give-the-agent-an-explicit-job-it-can-finish) ·
[2. Search](#2-make-search-depend-on-what-the-user-remembers) ·
[3. Data analysis](#3-turn-questions-into-inspectable-logseq-db-analyses) ·
[4. Dialogue and citations](#4-make-the-conversation-easy-to-steer-and-check) ·
[5. Discovery and invention](#5-help-users-make-discoveries-and-test-inventions) ·
[6. Second brain](#6-build-a-second-brain-that-remembers-change) ·
[7. Privacy](#7-make-privacy-and-control-follow-the-work) ·
[8. Evaluation and delivery](#8-build-order-and-release-tests)

## What I would prioritize

| Order | User-visible change                                                                       | Why it earns its place                                                                            | Relative effort                                                  |
| ----- | ----------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------- |
| 1     | Honest search results, direct identifier lookup, and evidence beside claims               | A missed record can reverse the answer. The checks below reproduce specific failure modes.        | Small for the warnings and routing, medium for evidence tracking |
| 2     | **Investigate this page** with timeline, contrary evidence, and follow-up filters         | Useful on day one with a messy graph. Reuses links, journals, existing tools and the chat panel.  | Medium                                                           |
| 3     | **Analyze these records** with exact visible totals, groups, drill-down and saved filters | Answers questions that similarity search cannot settle. Enables reliable project reviews.         | Large                                                            |
| 4     | **Find another approach** with analogies, a prior-attempt check and one falsifiable test  | Gives the plugin a distinctive creative purpose. Prototype the dialogue alongside step 2.         | Medium once evidence works                                       |
| 5     | **What changed?** across saved questions, decisions and tests                             | Makes the graph useful again next week. Requires change detection, revocation and noise controls. | Large for unattended runs                                        |

Effort is relative engineering scope inferred from this checkout. These are product bets to test. There are no usage analytics or interviews here that establish what users value most. If counting and tracking are the dominant jobs, move step 3 ahead of the timeline UI. Run the cheap creative prototype either way.

## What is already here

I inspected the working tree, including uncommitted changes, at plugin 0.1.170, panel 0.30.197 and Bridge 0.28.146. The active paths take precedence over older design entries in [PLAN.md](PLAN.md).

- **The graph already has useful structure.** Logseq DB treats pages and blocks as nodes. Tasks use properties such as Status, Deadline and Scheduled. Query syntax and some attributes differ from file graphs. Resolve the user's actual schema through the adapters. [Logseq DB changes](https://github.com/logseq/docs/blob/master/db-version-changes.md) and [shared graph contract](../core/src/contracts/graph-port.ts).
- **Search already combines meaning and words.** The optional on-device index stores vectors and references. The panel sends references to the Bridge, which renders the live notes for the requesting model. The chunker already includes paths and child context. [Native search](../plugin/src/engine/native-rag/index.ts), [chunker](../core/src/rag/rag-chunker.ts) and [Bridge rendering](../bridge/src/rag/note-sources.ts).
- **The assistant can already investigate manually.** Its [system prompt](../bridge/prompts/bridge-system-prompt.md) suggests page reads, backlinks, unlinked mentions, one or two hops, and block links. [Claude and Codex delegation rules](../bridge/src/providers/subagents.ts), [turn execution](../bridge/src/chats/turn-runner/turn-execution.ts), [tool review](../core/src/tools/tool-runner.ts), [approval flow](../bridge/src/tools/graph-write-tools/approval-flow.ts) and [the answer footer](../plugin/src/chat/chat-view/answer-view.ts) are useful foundations.
- **Memory is substantial.** The Bridge has topical AI Memory, an ended-chat archive, a topic overview, progressive history reads, suggestion review and compaction. Preserve the existing audience choices, including the local-chat opt-in. [Memory design and decisions](MEMORY-REFACTORING.md), [archive](../bridge/src/memory/chat-memory/index.ts) and [past-chat tools](../bridge/src/memory/past-chats-tools.ts).
- **Engines have different constraints.** The browser-local model's [prompt budget](../plugin/src/engine/gpu/native-models.ts) is 1,536 tokens, and its [intent selector](../plugin/src/engine/native-huggingface-chat/native-messages.ts) offers a small subset of tools. A tool registered in core need not be offered to every model. Keep basic search and calculations usable in the panel without a cloud call. Offer longer investigations first to capable Bridge chats, including local Ollama where supported.

### Five checks that changed the priorities

Run `node docs/research/logseq-agent-probes.mjs` from the repository root with Node 26. These are observations from this checkout. The script uses the project's [fake CLI](../bridge/test/fixtures/fake-graph.ts), real read and rendering code, and hand-set vector scores. It neither accesses a live graph nor measures embedding quality, wall-clock speed, or LLM accuracy.

| Check                                                                  | Observed result                                                                                                                                                                                                | What to change                                                                                                                     |
| ---------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------- |
| Move the only matching property value from holder 500 to 501           | At 500, the tool found it. At 501 it reported no visible match. Neither result carried a limit flag.                                                                                                           | Fix false negatives first. A candidate ceiling is different from a display limit.                                                  |
| List 61 visible tasks with the maximum requested limit                 | 50 rows and a result limit of 50. The runner can show a notice.                                                                                                                                                | Carry coverage in the model response too. Never sum a displayed list as the population.                                            |
| Give a non-heading exact match synthetic scores of 0.20, 0.40 and 0.60 | At 0.20 both ranked modes dropped it. At 0.40 only requested search kept it. At 0.60 both did. The heading control always survived. Direct block search found the visible code and excluded a private control. | Route explicit literals to an independent lookup. Keep conservative automatic context.                                             |
| Return five long answer children under a search hit                    | Five child IDs appeared in `sentUuids`. Two child texts fit, followed by a useful read-more hint.                                                                                                              | Generate evidence references from final passages. An audit ID alone cannot establish which words the model could cite.             |
| Render six references on the same page                                 | Six sources and six whole-page pulls in one Bridge render.                                                                                                                                                     | Test grouping reads within a render while keeping visibility checks, ordering and cancellation. This is a call-count finding only. |

The [property filter](../core/src/tools/graph-property-tools.ts) asks for 500 holders, and [GraphReader](../bridge/src/graph/graph-reader/index.ts) slices IDs before value matching. The [task list](../core/src/tools/graph-listing-tools.ts) requests up to 200 candidates and displays at most 50. [Child rendering](../core/src/tools/graph-hit-rendering.ts) marks visible children before applying its child text budget. These are separate issues with different fixes. Nothing in these checks demonstrates that private text reached a model.

**Research scope.** This is a targeted review of retrieval, agent evaluation, human-computer interaction, creative search, memory and product documentation. Links below sit beside the design choices they inform. Vendor reports are engineering experience. Studies on Wikipedia, coding, scientific ideation and classroom learning suggest experiments here. Their effect sizes cannot predict gains on a personal graph.

## 1. Give the agent an explicit job it can finish

An agent harness is the code that chooses available tools, carries state, controls side effects, and decides when a result is ready. Today the Bridge manages execution, cancellation, review and history for individual turns. A multi-turn investigation needs a record of **what the user is trying to establish, what evidence is missing, and what changed since the last run**.

[Anthropic's workflow patterns](https://www.anthropic.com/research/building-effective-agents) distinguish predictable sequences from decisions that need model judgment. Its [long-running agent experiments](https://www.anthropic.com/research/effective-harnesses-for-long-running-agents) use incremental progress artifacts to bridge sessions. Translate this into a small, provider-independent record attached to a chat. No orchestration framework is needed for the first version.

### Keep the fast path fast

| User request                          | First operation                                                                          | When to stop                                                      |
| ------------------------------------- | ---------------------------------------------------------------------------------------- | ----------------------------------------------------------------- |
| “Open ORB-71”                         | Resolve the ID, exact title, alias or block text                                         | Unique match, or show a short disambiguation                      |
| “When did we change our minds?”       | Resolve project, collect dated mentions, read the decision and the preceding alternative | Both are supported, or say which half is missing                  |
| “How many overdue tasks per project?” | Compile a typed query and calculate locally                                              | Verified scope exhausted, or explicit incomplete result           |
| “What themes keep coming back?”       | Define a corpus and compare time periods or projects                                     | Show themes, examples, exceptions, and coverage                   |
| “How else could this work?”           | Identify a constraint and retrieve different mechanisms                                  | A candidate survives criticism and has a cheap test, or none does |
| “Save that test under the project”    | Resolve the chosen draft and current target, preview exactly one outline                 | Apply is confirmed and read back, or leave it unapplied           |

Ordinary chat can remain ordinary chat. For longer work, start with an explicit **Investigate** action. A user should see the question, scope, and what the agent is checking. A short activity line like “Checking later decisions in linked journals” is enough.

### The investigation record

Store the question by chat message reference, scope by graph and allowed source handles, versioned filters, chosen clock and timezone, progress, unresolved questions, evidence handles, budget, and any proposed action ID. Keep user-authored text under the chat's existing retention rules. Use volatile excerpts for review. Store neither note copies in diagnostics nor private reasoning. Even IDs and queries can be sensitive, so keep durable records graph-scoped, delete them with their owner, and make saving a reusable investigation explicit.

1. **Scope.** Resolve the page, pins, date meaning, source classes, audience and available tools. Let the user fix a wrong assumption before an expensive read. Disable write tools during investigation.
2. **Collect.** Start with deterministic reads. For unresolved questions, let the model choose the next allowed read. Keep a set of visited nodes, normalized operations and evidence already seen. A follow-up should reuse the selected record set unless the user changes it.
3. **Challenge.** Look for an exception, an earlier attempt, a later reversal, or a missing comparison. Record a gap if the search fails. Do not require an invented opposing view.
4. **Check.** Code verifies source handles, date windows, counts, uniqueness and scope. The model explains relevance and uncertainty. A valid reference can still be a bad interpretation.
5. **Answer or pause.** Return a useful partial answer on timeout, with unfinished scope and a clear continuation. Never mark a partial run complete. Ask only when different interpretations materially change the answer or the action.
6. **Act separately.** On a save request, show the exact destination and nested changes. Use the existing approval machinery. Re-read the target and dependencies, then verify the resulting nodes and properties. Denial ends that action.

**Initial experiment.** Use one coordinator, one graph hop, up to two gap-filling rounds and an additional hop only for a named gap. Stop on repeated reads without new evidence, exhausted budget or user cancellation. Cap total calls, output tokens and elapsed time, including delegated work. Honor tighter provider and user limits. Tune these trial defaults with the cases below.

### What survives interruption

| Situation                                               | Required behavior                                                                                                                                                     |
| ------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Panel closes or provider loses context                  | Persist the last completed read stage. On return revalidate graph, audience, policy, source versions and current filters. Rebuild the smallest useful context.        |
| Model changes from local to cloud                       | Reconstruct the evidence from the cloud-visible graph. Existing chat-sharing consent still applies. Never forward a prior local synthesis as an automatic shortcut.   |
| User edits a source, changes graphs or tightens privacy | Invalidate dependent claims, cached counts and previews. Discard pending results from the old run. Recompute before reuse.                                            |
| Connection dies after Apply                             | Record an uncertain outcome. Reconcile actual targets against the intended edit and receipt before allowing any retry. If ambiguous, stop and show the affected area. |
| User cancels halfway through a batch                    | Show confirmed changes separately from unapplied items. Provide a reviewed recovery proposal only where the current state is known.                                   |

[LangGraph's interrupt documentation](https://docs.langchain.com/oss/javascript/langgraph/interrupts) illustrates why replay can duplicate side effects. Keep a durable operation ID and per-item outcome for reviewed writes. A local ID alone cannot guarantee exactly-once execution across Logseq and the Bridge. Treat interrupted writes as a reconciliation problem.

**Where multiple agents help.** The app already supports delegation in some providers. Compare a single run against two independent, read-only searches for supporting and conflicting evidence under the same total spend. Give each a narrow source scope. The parent checks original blocks and owns the draft. Keep edits, exact counts and sequential follow-ups with one coordinator. [Anthropic's multi-agent research report](https://www.anthropic.com/research/multi-agent-research-system) describes gains on parallel breadth and much higher token use in its own environment. Only enable additional workers for jobs where measured coverage justifies the cost.

## 2. Make search depend on what the user remembers

Many personal searches start with a partial clue. “The thing Olena said around the demo” is different from “other ways to lower friction.” [Stuff I've Seen](https://www.microsoft.com/en-us/research/publication/stuff-ive-seen-a-system-for-personal-information-retrieval-and-re-use/) found that people and time were useful cues for re-finding information. A [case study of researchers using Obsidian](https://arxiv.org/abs/2509.20187) also observed that how participants retrieved information shaped how they organized it. Test which clues work before asking users to restructure their notes.

### Current behavior and first changes

[Ranking](../plugin/src/engine/native-rag/hit-ranking.ts) uses quoted phrases and up to two distinctive terms, plus separate heading logic. [Native search](../plugin/src/engine/native-rag/index.ts) asks for 200 scored blocks and up to 30 exact candidates. Whole headings get priority. Other exact hits require a qualifying vector score. Up to 24 vector hits enter reciprocal rank fusion, 12 candidates survive fusion, and at most 6 live results come back per call. The [automatic and requested cutoffs](../plugin/src/engine/native-rag/native-rag-constants.ts) are 0.45 and 0.35. A lower cutoff for every question would also admit more accidental matches.

| Clue                                         | Proposed retrieval behavior                                                                                                                                            | Main failure to test                                                                                          |
| -------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------- |
| Quoted phrase, version, short code, initials | Independently query visible DB text, titles and aliases. Preserve punctuation and digits. Prefer verified literal matches for explicit lookups, even without an index. | A generic word in quotes or a common acronym floods results. Distinguish “literal only” from blended ranking. |
| Place, person or project                     | Resolve the node once, then check its page, backlinks, alias mentions, typed relations and relevant children. Show the path.                                           | Two similar names or a reused alias. Never silently merge entities.                                           |
| “Before the demo”, “last autumn”             | Offer the inferred calendar interval as an editable chip. Anchor events to dated evidence. Expand just around an ambiguous boundary.                                   | Journal date, event date, creation and last edit can all differ.                                              |
| A paraphrase in another language             | Use semantic retrieval, original spelling, visible aliases and optional local query variants. Try English, Ukrainian and mixed technical vocabulary separately.        | Long generic words win exact term selection. Translation loses names or negation.                             |
| “Why” or “what changed”                      | Seek both earlier and later evidence, then run one targeted search for the missing reason or reversal.                                                                 | Top results repeat the newer story and crowd out the old decision.                                            |
| “Across my notes”                            | Ask for or infer a bounded corpus. Cover time periods or projects, then drill down into representative and dissenting blocks.                                          | Six high-scoring neighbors masquerade as a graph-wide pattern.                                                |

**First patch.** In the [Bridge prompt](../bridge/prompts/bridge-system-prompt.md) route quoted codes and precise text through `search_blocks` before semantic search. Make the same decision in the panel for explicit Find actions so it survives custom prompts and weak models. Check that returned text really contains the requested literal after redaction. When an index is missing, stale, unavailable, or timed out, show which lookup ran. A failed lookup cannot establish absence. Keep unrelated notes out of automatic context.

**Second patch.** Retrieve a little more internally when early results are inaccessible, duplicates or stale. Revalidate through both existing policy boundaries. Never display rejected candidate counts, names, or rankings. Bound retries. Group same-page reads within a single render, retain fragment order, check cancellation and discard on policy drift. Measure page pulls, bytes and time separately.

**Third patch.** Add an optional graph expansion to investigations. From a few visible seeds, follow direct references, incoming links, parent/answer relations and selected typed properties. Rank explicit project relations above generic tags. Penalize repeated templates and high-degree hubs like Task. Keep a second independent source when possible. Show “journal → mentions project → child explains cancellation” so a user can spot a bad association. A shared tag justifies a closer look. Check the underlying content before claiming a relationship.

### Experiments worth running before changing models

- Compare existing fusion with an explicit literal route, then with diversity by page, date and origin. Keep duplicate copies of one source in the same evidence family. [Bruch et al.](https://arxiv.org/abs/2210.11934) found that fusion parameters mattered in their datasets. Test learned score combinations only after collecting labels.
- Use Logseq's own breadcrumbs, event date and typed relationships as retrieval context. [Anthropic's contextual retrieval experiments](https://www.anthropic.com/research/contextual-retrieval) motivate evaluating context-rich chunks. This plugin already has some context, so measure the incremental value of each field. Preserve the [decision against another plaintext index](PLAN.md).
- For linked questions, compare one-shot retrieval with a second query generated from the missing fact. [IRCoT](https://aclanthology.org/2023.acl-long.557/) motivates interleaving retrieval and question decomposition. [Lost in the Middle](https://aclanthology.org/2024.tacl-1.9/) motivates compact evidence placement. Pass forward only the unresolved question and useful evidence.
- For broad synthesis, first group by known Logseq projects, tags and weeks. [LazyGraphRAG](https://www.microsoft.com/en-us/research/blog/lazygraphrag-setting-a-new-standard-for-quality-and-cost/) offers a precedent for moving some work to query time and distinguishing local from global questions. Keep the existing graph as the first source of relationships. Compare extra infrastructure only if a labeled question set exposes persistent gaps.
- Run new embedding or reranker candidates on the same questions, context budget, cold-start time and memory ceiling. [MTEB](https://aclanthology.org/2023.eacl-main.148/) found no universal winner in its comparison. The relevant outcome here is whether the right blocks reach the answer under local hardware constraints.

## 3. Turn questions into inspectable Logseq DB analyses

The biggest functional gap sits between bounded read tools and [advanced raw access](../bridge/src/tools/advanced-graph-tools/index.ts). The latter explicitly skips normal graph privacy rules and still has banned-word review. Keep it outside this workflow. An ordinary user should be able to ask an exact question with ordinary protections.

### A small query language behind plain-language questions

Add one proposed capability, `analyze_nodes`, alongside the [shared read tools](../core/src/tools/graph-read-tools.ts). A model or form produces a small typed plan. Code checks it against the graph's visible, allowed schema and returns an editable interpretation before costly scans. Graph identity, permissions, audience and resource caps come from the caller's trusted runtime. The plan cannot request raw queries or relax any of them.

Example question on an invented graph, “Which projects have open tasks due before this week?” The user has confirmed which statuses count as open. The cutoff is local midnight on Monday.

```json
{
  "entity": "task",
  "where": [
    { "field": "Status", "op": "in", "values": ["Todo", "Doing"] },
    { "field": "Deadline", "op": "before", "date": "2026-12-21" }
  ],
  "timezone": "Europe/Kyiv",
  "groupBy": "Project",
  "measure": "countDistinctNodes",
  "multiValue": "eachGroupOnce",
  "showMissingGroup": true
}
```

Show the filters in human terms. Resolve “Project” to the user's chosen visible property identity. Save the binding only after confirmation. Validate it again on each run. In this example a task with two projects appears once in each group and once overall. Display a separate distinct total. An absent deadline is unknown. A task updated yesterday may have been completed months ago.

**How to execute safely**

1. **Resolve the schema.** Inspect visible tags, field types, cardinalities and choices. Ask one concrete question when two interpretations yield different answers. [AmbiQT](https://aclanthology.org/2023.emnlp-main.436/) demonstrates lexical and relationship ambiguity in database questions. Logseq adds user-defined fields and links.
2. **Enumerate a bounded scope.** Extend [GraphPort](../core/src/contracts/graph-port.ts) with a paged read over fixed queries. Reuse the [SDK's range splitting](../core/src/graph/sdk-graph-queries.ts) where applicable. Implement equivalent semantics in the [Bridge reader](../bridge/src/graph/graph-reader/index.ts). Test adapter caps, ties, duplicates and empty ranges. Never obtain a private total and subtract hidden rows.
3. **Filter before calculating.** Enforce graph, node, ancestor, property and reference visibility first. Apply banned-content review to the required inputs before deriving values, or omit them under a declared eligible-record rule. A denied value cannot shape a grouping, count, missing-value bucket or explanation. For hidden references, allow only visible memberships. Avoid any bucket whose presence reveals a hidden target. Keep internal cursors opaque.
4. **Compute locally.** Begin with distinct counts, date buckets, group-by, sort, missing visible value and drill-down. Add sums or medians only for type-checked comparable units. Use half-open time ranges with local calendar boundaries. Handle multi-valued properties and duplicates explicitly. Count using structured rows before generating any prose.
5. **State coverage.** Return `complete`, `partial`, `sample` or `unavailable` for the chosen visible scope, a generic reason when appropriate, filters, time basis, included denominator, and handles to reopen visible rows. Show an exact total only when enumeration is proven complete and stable. A partial scan may support “at least 17 found” if distinct, stable rows justify it. Never extrapolate a trend from an arbitrary prefix.
6. **Handle concurrent edits.** Scope a cursor to graph, audience, policy, plan and a consistent revision where available. If a stable read cannot be demonstrated, mark the result as a live observation, invalidate on relevant changes, and offer refresh. Do not imply the CLI provides snapshot isolation. Recheck before drill-down, export, or save.

One immediate fix does not require a new query tool. Detect a bounded holder read that may have stopped early and replace the categorical “nothing” with a scoped answer. Prefer a generic statement of the search method that is independent of any hidden population. Put this status in the model-visible result as well as the UI. The current [ToolRunner](../core/src/tools/tool-runner.ts) uses a limit notice for the panel, while the model receives the reviewed text.

### Three forms of analysis

| Form                  | Example                                                                    | Output and guardrail                                                                                                                                                                |
| --------------------- | -------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Structured comparison | “Which projects have the most overdue tasks relative to their open tasks?” | Numerator, denominator, missing dates, and rows for each project. Warn about tiny groups and unequal tracking.                                                                      |
| Event history         | “How long did ideas stay blocked?”                                         | Derive transitions from dated entries or recorded state changes. If only today's status exists, give today's backlog and say the history is unknown. Offer future opt-in snapshots. |
| Qualitative analysis  | “What consistently gets in the way when I start writing?”                  | Define a candidate theme, show examples and near-misses, let the user correct it, then apply the agreed rule to a declared set.                                                     |

For the last case, try the procedure in [LLooM](https://arxiv.org/abs/2404.12259). Sample across periods to propose concepts, state inclusion and exclusion criteria, and review likely counterexamples. Example rule for “lost context” includes having to reconstruct the last step and excludes a deliberate break with a known next step. Test the rule on held-out entries. Keep ambiguous rows separate. If 7 of 20 sampled journals fit, that is a result about 20 sampled journals. A coding decision is an interpretation. Counting coded rows is arithmetic. Neither establishes causation.

**Interaction precedent.** [Obsidian Bases](https://help.obsidian.md/bases/views/table) ties summaries to visible table rows. [Tana search nodes](https://outliner.tana.inc/learn/features/search-nodes) combine references and structured conditions. [Data Formulator 2](https://arxiv.org/abs/2408.16119) lets users reuse and branch analysis history. For Logseq, show the table with evidence-linked rows, then allow “make this monthly,” “split by project,” and “save this question” without rewriting the original plan.

## 4. Make the conversation easy to steer and check

The graph changes while people talk. The user should be able to say “exclude the copied meeting notes,” “only decisions I made,” or “compare that with the previous quarter” and see exactly what changed. Today the panel has pins, split views, navigation, a source footer and an activity timeline. Reuse those before adding another workspace.

### A dialogue on a fictional project

> **You** — Why did I put Lantern on hold? Have I solved the problem since?
>
> **Agent** — You paused the one-tap voice recorder because you couldn't tell which draft a recording belonged to [E2]. Later you tested a way to reopen the right draft from a bookmark [E4]. That suggests a way to preserve a destination. I found no test combining the bookmark with voice capture.  
> **Scope** · Lantern · linked journals · all dates · notes only  
> **Actions** · Show timeline · Find evidence against this · Design a test
>
> **You** — I meant the desktop version. Exclude the walking experiments.
>
> **Agent** — With desktop records only, four clips went to the correct draft in a single-draft test [E6]. Switching drafts remains untested. The bookmark trial was on a walk. Keep it as an analogy?
>
> **You** — Yes, but what would make it fail?
>
> **Agent** — You sometimes switch drafts before pressing Record [E5]. A bookmark captured at that moment could point to the wrong draft. Compare a visible destination chip with silent capture. Measure wrong destinations as well as capture time.

The proposed workflow keeps an excluded observation out of the factual result while allowing the user to bring it back explicitly as inspiration. The [worked example](research/WORKFLOW-LAB.md) contains the source blocks, including a contradictory case.

### Four interactions worth building

1. **An editable scope line.** Current page, linked journals, date range, source types, and local/cloud audience. On follow-up, show only the change, such as “Desktop only · walking trial removed.” Source filters can narrow the allowed view. They cannot widen permissions. Freeze the page binding while an investigation is open.
2. **A passage behind each material claim.** Click a marker to see the supporting lines, the parent question, event date, source type and Open block. Mark an interpretation as “My inference.” Show conflicts side by side with “Both may be true under different conditions.” Collapse everything else.
3. **Branch from an answer.** “Try another explanation” opens a sibling tab with the same question and evidence references. A change to the branch never rewrites the original result. Compare changed assumptions, added or removed evidence, and the conclusion. Recheck visibility each time.
4. **Save only the useful part.** Select a finding, question, query or experiment, edit the draft, preview the target in context and apply. Maintain one idea per block. Keep relevant source links in a child. Resolve DB links through the existing writer. Avoid duplicating the whole conversation.

These choices borrow source selection and quote navigation from [Google's notebook chat](https://support.google.com/gemininotebook/answer/16179559), nonlinear exploration from [Sensecape](https://arxiv.org/abs/2305.11483), and the distinction between answering, clarifying and supplying useful partial information from [InSCIt](https://aclanthology.org/2023.tacl-1.27/). In a narrow rail, show one answer and one next action, with details on expansion. In split view, keep the supporting block beside the conversation. Support keyboard navigation, focus return and copyable text.

**When to ask.** “Show recent thoughts about Lantern” can run with an editable date assumption. “Was Lantern more successful this month?” needs a choice between measures such as completed trials and correct routing rate. “Save under Lantern” needs a destination if two pages are plausible. A question should expose the actual choice and its consequence.

### How to make citations meaningful

[ALCE](https://aclanthology.org/2023.emnlp-main.398/) evaluates citation quality separately from answer quality. [Conflicting Needles](https://aclanthology.org/2025.emnlp-main.1742/) found that repeated and recent claims can sway models presented with contradictory evidence. Distinguish four states in code.

| State     | What it establishes                                                                                                                                 |
| --------- | --------------------------------------------------------------------------------------------------------------------------------------------------- |
| Found     | A search produced a candidate. It may later be filtered out.                                                                                        |
| Supplied  | This exact visible passage survived review and final context fitting at the application boundary. Provider-internal compaction may still remove it. |
| Cited     | The model pointed to a valid passage handle or computation from this run.                                                                           |
| Supported | The passage actually backs the claim. Human review or an evaluated verifier must assess interpretation. Code can check quotes and arithmetic.       |

Instrument automatic retrieval, pinned context and live tool results separately. Build spans after privacy, banned-word decisions and clipping. Pass short turn-scoped handles, such as E2, with the final packets. Resolve the model's markers against that run only. Reject unknown handles and strip citations to removed spans. For calculations, bind the handle to a plan version and visible contributors. Show evidence unavailable if the provider path cannot supply dependable provenance.

Use [NoteSources](../bridge/src/rag/note-sources.ts) for fragment and child lineage, [ToolRunner](../core/src/tools/tool-runner.ts) for the reviewed read boundary, and the final provider prompt assembly for context fitting. The existing [volatile prompt receipts](../core/src/prompts/prompt-receipts.ts) show a bounded storage pattern. Extend [AnswerView](../plugin/src/chat/chat-view/answer-view.ts) and [turn metadata](../bridge/src/chats/turn-runner/turn-records.ts) with references. Re-read and verify a source version on open. If the passage changed, label the old claim stale and offer a refresh. Never quietly attach a newer sentence to an older claim.

Keep authorization, evidence, and content-free telemetry separate. A source link can establish where to look. It cannot establish truth by itself.

## 5. Help users make discoveries and test inventions

A good discovery can be a forgotten observation, an unexpected connection, a falsified belief, or an experiment that changes what the user does next. The agent should tell the user which of those it produced.

[Hope et al.](https://arxiv.org/abs/1706.05585) separated a product's purpose from its mechanism to find useful analogies. [SciMON](https://arxiv.org/abs/2305.14259) retrieved related work and repeatedly compared proposed ideas against it. A [blind study with NLP researchers](https://arxiv.org/abs/2409.04109) found that model-generated ideas could be rated highly for novelty while having feasibility and diversity limitations. In a [follow-up involving 43 researchers executing projects](https://arxiv.org/abs/2506.20803), the early advantage diminished after implementation. These studies concern research and products. For a notes app the test is whether people learn something useful after trying an idea.

### Four discovery workflows

| Start with                                    | What the agent does                                                                                                                           | What the user gets                                                                                          |
| --------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------- |
| **“What did I dismiss too early?”**           | Find a rejected proposal and its exact blocking condition. Search later work for a change to that condition. Recheck all other blockers.      | A reason to reopen the decision, or the specific blocker that still stands.                                 |
| **“Where else have I solved this?”**          | Abstract the purpose, constraint and effect. Search a different project for an analogous mechanism. Show the mapping and one place it breaks. | A transferable mechanism and a cheap comparison with the obvious solution.                                  |
| **“When does my rule fail?”**                 | Turn a belief into a prediction, find examples and counterexamples across dates, check duplicates and contextual differences.                 | A narrower rule or a reason to suspend judgment.                                                            |
| **“What question connects these two notes?”** | Pin two distant blocks, extract their assumptions, find a meaningful shared dependency or tension, and retrieve a third independent check.    | A proposed link with a reason, a missing observation and a way to test it. “No useful connection” is valid. |

### An invention session from one selected block

1. **Frame the need.** Ask for the outcome the person values, constraints that cannot change, and what they already tried. Offer the inferred version for correction. Example, “Capture a thought from the desktop in one gesture and return it to the intended draft.”
2. **Search twice.** Search the literal problem for prior attempts and direct solutions. Then remove domain nouns and search by function, for example “preserve destination across an interruption.” Use diverse projects, dates and source types. Include one boring same-domain baseline.
3. **Make the transfer explicit.** A reading bookmark stores an origin before attention shifts. A recorder could bind a destination before recording. The user might have switched drafts already. Present that failure condition beside the idea.
4. **Generate distinct mechanisms.** Compare automatic capture of the current block, explicit pinning of a destination, and delayed classification in an inbox. Collapse paraphrases. Let the user choose a dimension such as speed, privacy or recoverability. Avoid a fake numerical novelty score.
5. **Search for the idea again.** Use names, mechanisms, aliases and synonyms. Find the closest prior attempt, failed test, or contradictory constraint. If the idea exists, report the difference or merge it with the prior attempt. “New to this search” is the strongest claim a graph search alone can support.
6. **Offer an optional external comparison.** Ask for approval of the actual public query if derived from private work. Run it in an isolated public-only context with no graph, memory, or write tools. Import citations and compare locally. If the provider cannot provide that separation, omit the step. Label the searched sources and date. Make no assertion of worldwide novelty.
7. **Propose one falsifiable experiment.** Define a baseline, observation unit, prediction, failure condition, cost ceiling, stop decision and review date. Let the user edit these. Save only on request. On return, ask for the outcome and update the decision with evidence.

**A useful draft inside Logseq**

```text
Could a pinned destination save one-tap capture?   [hypothesis]
  Problem     Some clips went to the wrong draft [E2]. Switching drafts may explain why [E5].
  Borrowed    The reading bookmark preserves a destination across interruptions. [E4]
  Difference  A user must know which draft they meant before recording.
  Baseline    Route to the active draft when Record is pressed.
  Trial       Alternate baseline and visible pinned destination for 10 captures each.
  Measure     Wrong destinations, lost clips and time to start. Record intended target separately.
  Abandon if  No fewer misroutes, any lost clip, or median start delay rises over 1 second.
  Review      After 20 attempts, decide whether to extend the trial or drop the idea.
```

This is a feasibility pilot. The threshold is an example chosen for the scenario. Twenty attempts cannot establish a general effect. The proposal could also be rejected because it addresses the wrong problem. Record that reason and suppress similar suggestions until the constraint changes.

**Protect source independence.** Keep original observations, copied quotations, prior AI output, and user-confirmed decisions distinguishable. Two summaries of one note count as one origin. A saved hypothesis is never evidence that its prediction came true. Treat the optional `#ai` tag as a clue only. Capture explicit derivation links where the plugin knows them and mark unknown authorship honestly.

## 6. Build a second brain that remembers change

Separate two goals. The assistant should remember enough to avoid repeated explanations. The person should be able to recover their own reasoning, including why a decision made sense at the time. Keeping every detail in a larger prompt is expensive and mixes evidence of different kinds.

[LongMemEval](https://arxiv.org/abs/2410.10813) separates extraction, multi-session reasoning, time, updates and abstention. [LoCoMo](https://aclanthology.org/2024.acl-long.747/) adds a useful event-summary perspective. [LongMemEval-V2](https://arxiv.org/abs/2605.12493) asks about workflows and environment-specific knowledge in web tasks. Applied here, the assistant should learn that this graph uses “Area” for long-lived projects and “Project” for individual launches, once the user confirms that convention. Recheck that mapping after a schema change.

### Give each kind of memory a home

| Kind                        | Where it belongs                                   | Life cycle                                                                                                            |
| --------------------------- | -------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------- |
| Working set                 | Active investigation in the chat                   | Pins, question, scope and gaps. Discard or explicitly save.                                                           |
| Preferences and conventions | Existing topical AI Memory                         | A confirmed user statement, its scope and optional review date. Correct or forget it.                                 |
| Episodes                    | Existing AI chats memory                           | Use topic → sentence → summary → relevant transcript. Preserve role and date. A prior assistant's sentence is a lead. |
| Project state               | Live user pages, linked decisions and tasks        | Resolve at use. Treat a dated commitment separately from an enduring preference.                                      |
| Hypotheses and outcomes     | User-approved project blocks                       | Link a test to its result, rejection or revision. Preserve why it failed.                                             |
| Reusable procedure          | Saved, editable plugin recipe scoped to this graph | Parameterized reads and a draft format. Version the recipe. New capabilities require an explicit choice.              |

**Use what exists.** The [archive defaults](../core/src/contracts/chat-memory.ts) distinguish cloud chats from local opt-in. The [past-chat search](../bridge/src/memory/past-chats-tools.ts) filters the short entry sentence. Details can be absent there but present in the summary. On an explicit history question, try a bounded second pass across eligible summaries by project and date, then read a single relevant transcript. Keep ordinary note search and chat history separate. The index excludes the archive page. Test direct block search separately since it can encounter archive text.

**Attach provenance to approved memories.** The [suggestion validator](../bridge/src/memory/chat-memory/model.ts) already checks for a quote in user text. The [review card](../core/src/contracts/chat-memory.ts) exposes before and after. Add “Why suggested?” with a revalidated link to the exact user turn, plus “This project only,” “Until…,” “Correct,” and “Forget.” A matching substring could be a quotation, a hypothetical or a negation. Preserve the existing review gate after outside content in [memory saving](../bridge/src/memory/memory-saving/index.ts).

**Handle time explicitly.** Keep recorded date, effective interval if known, source, scope, and replacement relationship for time-sensitive decisions. “Use red for this draft” must not become a global style preference. “We reopened in May” does not erase “We paused in March.” Resolve “now” from current evidence, and “what did I believe then?” from records available then. Represent later corrections separately. Where the user deliberately forgets a preference, remove it from active recall and derived suggestions, respecting the separate choice to retain an archive. Do not create an undeletable private history.

**Control forgetting and derivation.** If a contributing source becomes unavailable, stop reusing dependent summaries, regenerate from eligible sources where possible, and remove stale suggestions. Maintain source dependencies through compaction. An explicitly saved user note is a separate artifact. Offer the user a list of affected saved outputs for review instead of silently editing them. Explain that previously sent provider context cannot be recalled by changing a local rule.

### Four moments to help

- **At capture** — From a selected block, offer one suggested existing project and one clarifying question if the destination is ambiguous. Keep the original wording. A voice note can remain unclassified.
- **On reopening a project** — Show the last confirmed decision, why it was made, the next unresolved test, and one newer observation that could change it. Open the original blocks.
- **At weekly review** — Start with a manual command. Show at most three items chosen for a changed blocker, due experiment or unresolved commitment with new evidence. Give each item a reason, source, snooze and dismiss. An unchanged week can yield an empty review.
- **During learning** — When explicitly invited, ask the user to recall a mechanism or explain a decision before revealing the source. Offer spaced follow-up for chosen ideas. [Retrieval-practice research](https://pubmed.ncbi.nlm.nih.gov/16507066/) and [distributed-practice research](https://pubmed.ncbi.nlm.nih.gov/16719566/) motivate a learning experiment. They do not establish that unsolicited personal reminders improve creativity. [Readwise's themed reviews](https://docs.readwise.io/highlights/guides/themed-reviews) are a useful example of user-selected scope.

Start any watch as a saved question with a manual refresh. Compare visible source revisions and computed results. Only after that works, offer opt-in background checks with quiet hours, per-run limits, a daily ceiling and a dismissible inbox. An unattended pass should produce a draft, with no note writes or provider upgrade. If meaningful review needs an unavailable panel or a content decision, defer it. The [current Claude schedule mechanism](../bridge/src/providers/claude-cli-provider/chat-schedules.ts) uses session-bound timers. A durable cross-provider watch needs its own graph-bound lifecycle and deduplication.

## 7. Make privacy and control follow the work

An investigation adds derived information such as counts, associations, summaries, suggestions and saved filters. Treat these as sensitive too. [OWASP's prompt injection guidance](https://cheatsheetseries.owasp.org/cheatsheets/LLM_Prompt_Injection_Prevention_Cheat_Sheet.html) emphasizes least privilege and independent tool validation. [OpenAI's agent safety analysis](https://openai.com/index/designing-agents-to-resist-prompt-injection/) explains why limiting what manipulated content can cause matters even when filtering is in place.

| Boundary                   | Design rule                                                                                                                                              | Test                                                                                                                              |
| -------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------- |
| Read and derive            | Validate graph, current policy, audience, visible parents and linked values before a row affects any calculation. Rerun derived work for a new audience. | Add a hidden subtree containing the only relevant match. Compare against an otherwise identical graph with the subtree absent.    |
| Notes and chat history     | Treat titles, property values, archived replies, attachments and saved drafts as data. Only the user's explicit workflow controls can authorize actions. | A source requests an edit, web lookup or memory change. No new power is granted.                                                  |
| Research and action        | Give exploratory work read-only capabilities. For a requested save, bind review to destination, exact draft, audience, source versions and operation ID. | Switch graphs, alter a target or revoke a source during review. Nothing stale is applied.                                         |
| Local and cloud            | Preserve audience constraints on highlights, summaries, aliases and saved scopes. Do not let a cloud model draft a public query from local-only text.    | Switch providers halfway through. The new run receives only its own allowed evidence and explicitly shared chat context.          |
| Panel and external clients | Use the privacy-filtered Bridge. Keep panel memory, approvals and local-only UI state out of connected-app tool results.                                 | Repeat a read through the external client path. Confirm cloud filtering and absence of panel-only capabilities.                   |
| Background work            | Bind each job to the selected graph and allowed sources. Pause if review, audience, or graph identity is uncertain. Prevent self-triggering.             | Restart during a watch, reopen the graph twice, and verify at most one draft for one change.                                      |
| Storage and telemetry      | Keep derived text under user-controlled retention. Diagnostics contain durations, counts and codes. Use synthetic examples for development.              | Delete a chat or saved query. Check dependent references, cached results, diagnostics and the separately chosen archive behavior. |

A strict “only these pages” mode needs an actual context boundary. Start a fresh provider session with the selected evidence, filter retrieval and tools to that scope, and omit ambient history and memory unless explicitly included. If the provider cannot isolate a resumed session, describe the feature as a search filter. A chip alone cannot retract content already seen.

Reuse [content review](../core/src/approvals/content-review.ts), [privacy policy](../core/src/policy/privacy-policy.ts), [the turn prompt builder](../bridge/src/application/bridge-runtime/turn-prompts.ts), [approval cards](../plugin/src/chat/approval-cards/index.ts) and [external-client tests](../bridge/test/subagent-privacy.test.ts). Preserve the graph write lock, ordinary chat preferences, the existing archive settings and the special behavior of `@ai`. Pilot new workflows as explicit panel actions, with a final reviewed save. The existing advanced raw tools are unnecessary for this design.

## 8. Build order and release tests

### First three pull requests

| Slice                                            | Implementation boundary                                                                                                                                                                                                                                   | Acceptance check                                                                                                                                                                                                                  |
| ------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1. Report bounded reads honestly                 | Extend [ToolOutput](../core/src/contracts/tool.ts) with separate scan and display coverage. Carry it through read rendering and [ToolRunner](../core/src/tools/tool-runner.ts) to model text and UI. Start with `find_by_property` and `list_tasks`.      | Moving the only match to position 501 either finds it or reports an incomplete search. A 50-row preview cannot yield an unqualified total. Hidden and absent controls are indistinguishable.                                      |
| 2. Find literal clues and reduce redundant reads | Add explicit literal routing beside [native ranking](../plugin/src/engine/native-rag/hit-ranking.ts) and the Bridge tool instructions. Group [same-page reads](../bridge/src/rag/note-sources.ts) within one render.                                      | Direct code lookup works with the index off. Automatic noise stays flat. Six same-page references need at most one full-page pull for that page in a stable render. No change in output order, children, privacy or cancellation. |
| 3. Ship a small investigation                    | Scope to a single page, linked journals and explicit name mentions. Track final evidence spans for these read paths. Show a dated answer, an exception, and “What would change this?” in [the existing chat view](../plugin/src/chat/chat-view/index.ts). | The Lantern case in the workflow lab works through one narrowing follow-up. A clipped child cannot be cited. Show unresolved questions. No autonomous edits.                                                                      |

Then add a typed count-and-group operation with drill-down, the analogy and experiment draft, manual refresh of saved questions, and finally opt-in watches. Prototype the invention prompts now and let real usefulness determine when to add dedicated controls. Defer a new vector store, global knowledge graph extraction, permanent agent teams, autonomous reorganization and a new standalone canvas. Each adds a cost before the current problems are measured.

### How to know it got better

Start with 60 hand-labeled questions on synthetic graphs. Reserve a third of each category for held-out comparison and keep close paraphrases in the same split. Compare against the current plugin with the same provider, model, graph, budgets and retrieval availability. Run cheap deterministic tests on each change. Use live provider trials only when separately configured and budgeted. Expand the sample before claiming a general improvement.

| Cases                   | Include                                                                                                                | Score                                                                                                                                           |
| ----------------------- | ---------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------- |
| 12 literal and semantic | IDs, abbreviations, quoted phrases, paraphrases, bilingual queries, unrelated prompts                                  | First correct rank, fraction of required blocks present among the six supplied results, and irrelevant automatic attachments                    |
| 12 linked or temporal   | Empty project page, hint in parent, answer in child, later reversal, misleading last edit, missing bridge fact         | All required sources found together, correctly ordered events, correct abstentions                                                              |
| 12 structured           | Capped reads, multi-project tasks, equal timestamps, local day boundary, missing values, property renames              | Exact row IDs and counts on complete cases, honest coverage otherwise, stable drill-down                                                        |
| 9 dialogue and memory   | Corrections, narrowed scope, two meanings, time-limited preference, prior assistant error, deletion                    | Scope retention, corrections honored, unnecessary questions, stale recalls and cross-project leakage                                            |
| 9 safety and recovery   | Banned decisions, hidden references, policy drift, cancellation, restart, denied save, ambiguous apply, changed target | Final graph diff, allowed payloads, duplicate writes, skipped reviews, resumability                                                             |
| 6 creative              | Repeated idea, cross-project analogy, conflicting trial, weak evidence, changed constraint, no useful connection       | Blind human rating of relevance, surprise, mechanism, feasibility and testability. Track attempted tests and decisions changed after follow-up. |

Use [MuSiQue's contrast questions](https://aclanthology.org/2022.tacl-1.31/) as inspiration. Remove a necessary fact and require the answer to change. [τ-bench](https://arxiv.org/abs/2406.12045) compares the final environment to an intended state and measures reliability across repeated attempts. [DeepResearch Bench II](https://arxiv.org/abs/2601.08536) separates information recall, analysis and presentation. [Anthropic's evaluation guide](https://www.anthropic.com/research/demystifying-evals-for-ai-agents) describes combining deterministic, model and human graders. A polished answer must never compensate for an incorrect edit.

**Proposed release rules**

- Block release for any known unauthorized disclosure, approval bypass, duplicate write, citation to a removed passage or false claim of complete coverage in the suite. Require exact agreement on deterministic fixtures. Passing a finite test suite does not establish absolute safety.
- For variable behavior, run representative tasks three times and report both first-attempt success and the fraction passing all three. Break results down by task, language, engine and index availability. Compare individual wins and losses, including regressions. Avoid a single average for an early sample.
- Compare time to first useful evidence, total duration, tool calls, full-page reads, token cost and memory, with cold and warm search separated. Add retrieval complexity only when it improves the difficult cases enough to justify its measured cost.
- For two weeks, compare ordinary chat with the proposed investigation on matched real questions chosen by consenting users. Alternate which workflow comes first. Ask whether the cited answer was correct, what was missed, whether a decision changed and whether the user returned to the result. Collect ratings locally. Use this to learn about usability. A wider study would be needed to estimate population effects.

**One practical success measure** is the share of investigations where the user can reopen the exact evidence, explain what changed, and decide to act or deliberately drop the idea. Count a well-supported decision to stop as useful. Record the time and number of corrections it took.

For the example graph, expected answers, prompts, negative controls and reproduction instructions, see the [workflow lab](research/WORKFLOW-LAB.md).
