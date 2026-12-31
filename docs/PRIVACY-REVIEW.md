# Cloud privacy review

21 December 2026 · Working tree based on `a8dfe22`, including uncommitted changes

**Current working tree** · All 38 [offline checks](check-privacy.mjs) pass and run with the [Orchestrator suite](../orchestrator/test/privacy-flows.test.ts). The findings below describe the original audit. Verification used synthetic data and local adapters.

The follow-up fixes stop first sync when Cloud lists have no shared rule, preserve static rules when an older panel omits them, and reject malformed banned words before applying graph rules. Acceptances now require exact text, source IDs and the same graph and policy generation. Graph changes invalidate outstanding reads and prevent queued messages from running on a different graph. Older queued requests without a graph identity are rejected when the runtime tracks a graph.

- The Orchestrator checks chat instructions and attachments. With banned words enabled, incomplete, empty or failed PDF extraction withholds the file. Images and scanned content inside otherwise readable PDFs can still contain unchecked text. Directly typed messages remain exempt by the [recorded project decision](PLAN.md#L272).
- Copies made before the fix are not cleaned. Review **AI chats memory**, **AI Memory** and older `@ai` answers from local models by hand, as described under Immediate containment.
- A rule for the page `Work` does not cover its sub-pages. Use `namespace:Work` for those.

The rest of this document is the review as written, before the fixes; its links point at lines that have since moved.

**Keep sensitive graphs disconnected from cloud models and external MCP clients until the release blockers below are fixed.** A note can be hidden in the plugin and readable in the Orchestrator. A second path can put private information in a future cloud prompt even when the original note is still hidden.

This review establishes what the code can disclose. It cannot establish whether anyone's real notes were previously sent. No production code, settings or live graph data were changed for this review.

## Immediate containment

- For sensitive graphs, stop the Orchestrator and disconnect external AI clients. Keep any continued work strictly local. Avoid cloud consultation, cloud models and advanced raw graph access.
- Turn off **both** automatic chat saving options and suspend `@ai` automation. Turning down the memory prompt budget alone leaves other readers and background work available.
- Before reconnecting, review existing **AI Memory**, **AI chats memory**, generated topics, saved transcripts and local replies for copied text. Protect or remove those copies with the owner's approval. A rule on the original cannot revoke an existing copy, chat history or provider session.

## Evidence and scope

Run `node docs/check-privacy.mjs` from the project root with Node 26. The [offline checks](check-privacy.mjs) use synthetic graph records, temporary settings, the real policy, renderers, workers and chat stores, an in-process MCP endpoint, and fake model adapters. They need no live graph, provider credentials or network. At the time of the original audit they ran separately and exited nonzero.

**33 checks ran. Five controls passed and 28 privacy assertions failed.** Several assertions exercise the same bug through different routes. Some test stricter isolation than the current product offers. The descriptions below distinguish model input captured at the adapter, cloud-scoped tool output, simulated timing, and deliberate sharing features. A failed check is not a count of real disclosures.

The five controls covered all 14 standard graph read tools with hidden fixtures, inherited restrictions and locality, ordinary blocked retrieval and attachment text at the API boundary, withheld local history and files on an API turn, and exclusion of mixed local/cloud chats from default background summarization.

### How data reaches a model

| Entry point               | Data path and review boundary                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| ------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Panel and floating helper | [Open pages](../plugin/src/app/share-open-pages.ts#L22) publish UUIDs. [Helper search](../helper/src/renderer/helper-note-search.ts#L13) asks Logseq for retrieval hits. The Orchestrator [renders sources live](../orchestrator/src/rag/note-sources.ts#L76) and [reviews attached text](../orchestrator/src/application/orchestrator-runtime/attached-context.ts#L129). Labels and ancestors need their own checks.                                                                        |
| Browser-local inference   | The [GPU worker](../plugin/src/engine/gpu/gpu-worker.ts#L313) embeds text and transcribes audio locally. [Fetching model files](../plugin/src/engine/gpu/transformers-runtime.ts#L145) is a separate network path. Dictated text becomes ordinary draft text and can go to whichever model receives the message.                                                                                                                                                                             |
| API and CLI providers     | Inspect the assembled API messages and system prompt, each follow-up tool result, and the history available to a resumed session. [Claude](../orchestrator/src/providers/claude-cli-provider/claude-arguments.ts#L68) and [Codex](../orchestrator/src/providers/codex-cli-provider/codex-process.ts#L55) configure allowed tools and optional web search. Those launch settings cannot retract data already supplied. Keep hosted search off when note text must stay out of search queries. |
| Connected clients         | The Orchestrator filters the [available tool list](../orchestrator/src/mcp/mcp-endpoint/index.ts#L150) and runs calls through the shared tool runner. Client identity must also govern content approvals and access to saved conversations.                                                                                                                                                                                                                                                  |
| Automated work            | The worker assembles a new message from graph content. The memory service calls a model separately and writes back into the graph. Both need checks on their inputs and on who can read their outputs.                                                                                                                                                                                                                                                                                       |

## Release blockers

### 1. Synchronization can silently broaden cloud access

**Reproduced with plugin and Orchestrator policy code.** Saving a static deny for a page hid it in the plugin. After a successful sync, cloud `get_block` still returned its body. The [plugin policy](../plugin/src/engine/privacy-store/index.ts#L209) evaluates static deny and allow lists. The [sync payload](../plugin/src/app/orchestrator-privacy-sync.ts#L109) omits both, and the [Orchestrator](../orchestrator/src/application/orchestrator-runtime/graph-factory.ts#L112) gets static rules from its own configuration. The [settings description](../plugin/src/settings/native-privacy-settings/native-privacy-settings-constants.ts#L35) also incorrectly implies allow rules can override a deny.

A separate first-sync test started with only one page on the Orchestrator Cloud list. A different page became readable after sync. [Migration](../plugin/src/app/orchestrator-privacy-sync.ts#L48) discards the old Cloud list and can remove the last entry from the new one. In the [policy](../core/src/policy/privacy-policy.ts#L142), a nonempty list restricts access. An empty list removes that restriction.

**Fix first.** Send a versioned graph policy containing every rule and require an acknowledgement for the exact revision before cloud access. Preserve administrator restrictions. Require all applicable allow policies to pass, with an explicit representation for “allow none.” Refuse incompatible migrations and test that migration never expands the readable set.

### 2. Background summaries can override a refusal to share history

**Captured at the summarizer.** In a cloud-only chat, an earlier message belonged to provider A. The user declined to share it with B. After a turn with B and a simulated idle period, B received the withheld message in the summary request. Automatic cloud-chat saving is [on by default](../core/src/contracts/chat-memory.ts#L10).

Normal turns use [recipient-aware history](../orchestrator/src/chats/chat-store/index.ts#L49). [Background processing](../orchestrator/src/memory/chat-memory/index.ts#L174) instead [maps the entire conversation](../orchestrator/src/memory/chat-memory/state.ts#L84) and sends [unsummarized messages](../orchestrator/src/memory/chat-memory/save-ended-chat.ts#L66) to the configured or last selected provider. The UI [promises to keep earlier messages from that provider](../plugin/src/chat/share-question/share-question-constants.ts#L20). A general warning that saved chats become readable does not resolve this conflict.

**Fix first.** Apply the recipient's sharing decision before summarization and persistence. Skip chats with incompatible audiences until explicitly shared. Include earlier summaries, recovered topics and the full transcript in the same decision. Invalidate pending work when consent changes.

### 3. Local outputs can republish private inputs

**Reproduced in two independent flows with a deterministic quoting model.**

- A local summarizer was selected for an eligible cloud chat while saving local chats was off. It received a `#private` memory line and copied it into a generated topic. The next [cloud system prompt](../orchestrator/src/application/orchestrator-runtime/turn-prompts.ts#L56) included that line under past topics even though its direct memory section was empty. [Summary generation](../orchestrator/src/memory/chat-memory/save-ended-chat.ts#L119) reads with the summarizer's locality. [Saved topics](../orchestrator/src/memory/chat-memory/graph.ts#L109) can have a wider audience.
- A local `@ai` model saw a private sibling in the page context of a public question. Its answer quoted that sibling. The [worker](../orchestrator/src/automation/graph-request-worker/index.ts#L394) passed no locality to [postReply](../orchestrator/src/tools/graph-write-tools/index.ts#L41). The reply was an ordinary `#ai` block and a later cloud read returned the quote.

The model must repeat or paraphrase protected data for these routes to disclose it. The code permits that output to cross the boundary. **Restrict inputs to the final audience**, or give generated text the most restrictive input permissions when it is created. Keep local and shared topics separate. If a protected write cannot happen atomically, keep the result local. [Manual chat saving](../orchestrator/src/tools/graph-write-tools/save-chat.ts#L30) already demonstrates a local-only write.

### 4. The same `@ai` note is reviewed on one path and sent unchecked on another

**Captured at the fake API adapter.** With a banned word and no approval, the attachment showed `[removed]`. The same word remained in the question under `<request>`. The [runtime](../orchestrator/src/application/orchestrator-runtime/index.ts#L214) calls `get_block.run` directly. That applies graph visibility but skips [tool result review](../core/src/tools/tool-runner.ts#L281). The [worker](../orchestrator/src/automation/graph-request-worker/index.ts#L306) then puts the result and [page title](../orchestrator/src/automation/graph-request-worker/inbox-job-records.ts#L73) into an ordinary message.

Apply the same checks to the entire generated question, descendants and page label before storing or sending it. Hold the job when required approval is unavailable.

### 5. An approved child exposes unapproved context

**Reproduced via search, semantic retrieval and attachments.** A Cloud allow list matched a tagged child alone. Direct cloud access to the parent was denied, yet [search breadcrumbs](../core/src/tools/graph-hit-rendering.ts#L110) and [retrieval paths](../core/src/rag/rag-chunker.ts#L223) revealed parent text. [Attached blocks](../orchestrator/src/chats/context-renderer.ts#L146) revealed the page title. This case depends on a child matching an allow list independently. Explicit inherited private marks held in the controls.

Check each ancestor with its own chain before rendering text, source labels, page names or IDs. Omit unauthorized segments even when the child is readable.

### 6. Approval follows a chat or UUID across recipients and edits

**Reproduced three ways.** A local approval carried into a cloud turn in the same chat. One external app's approval covered a second app. Edited retrieval text with the same UUID and banned term inherited the old approval. [Remembered choices](../core/src/approvals/content-review.ts#L183) are scoped to the chat and piece key or UUID. [External apps](../orchestrator/src/mcp/mcp-endpoint/index.ts#L284) share one chat ID.

Scope acceptance to graph, policy revision, recipient, locality, client, chat and a digest of the exact approved content. Expire it on changes. A stable UUID can preserve a denial. It cannot authorize unseen text.

## Other high-risk paths

### 7. Graph changes can select the wrong policy

- **Banned words.** After syncing separate lists for A and B and returning to A without another panel sync, B's list remained active. [Settings](../orchestrator/src/configuration/orchestrator-settings/index.ts#L287) store one global list. [Sync](../orchestrator/src/http/routes/setting-updates.ts#L67) skips the word update on a graph mismatch while reporting success. Normal panel synchronization can mask this until a standalone, background or MCP read.
- **Eviction.** After synchronizing 50 other graphs, returning to a previously denied graph exposed the page. [PrivacyRules](../orchestrator/src/policy/privacy-levels/index.ts#L153) evicts the oldest graph and falls back to legacy rules. A missing record must require fresh synchronization.
- **In-flight search.** In a controlled MCP test, graph A returned rows, then graph B became active before rendering. A's denied page appeared under B's policy. [Graph changes](../orchestrator/src/application/orchestrator-runtime/index.ts#L179) cancel running turns and pending app approvals. A [read in progress](../core/src/tools/graph-read-request.ts#L33) can still evaluate rows using the mutable policy.
- **Raw access.** With advanced access enabled for A only, a simulated discovery change selected B after the [permission check](../orchestrator/src/tools/advanced-graph-tools/index.ts#L62). The mock recorded an attempted read of B. No real raw query ran. This requires prior opt-in to a feature that deliberately skips graph visibility restrictions.

Store all policy fields per graph, select the graph before authorization, and bind reads, jobs and caches to the same graph and policy revision. Discard stale results before returning data, writing a reply or filling a cache. Serialize updates and reject partial syncs.

### 8. New restrictions can take effect too late

| Reproduction                                                                                                                                   | Observed result                                                                                                                                               | Required safeguard                                                                                                          |
| ---------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------- |
| Define `ai-access` after warming the [property cache](../orchestrator/src/graph/graph-reader/index.ts#L69)                                     | A block marked `none` was readable until refresh. The default cache lifetime is 60 seconds. This concerns newly discovered property definitions.              | Refresh security-relevant schema before relying on it. Invalidate on definition changes.                                    |
| Add `#private` directly after reading [memory](../core/src/memory/memory-page.ts#L43)                                                          | The fresh graph read hid the block while the cached cloud view retained it for reuse within 15 seconds.                                                       | Revalidate at send time. Cache IDs or bind rendered text to reliable revisions.                                             |
| Corrupt [settings.json](../orchestrator/src/configuration/orchestrator-settings/index.ts#L205) after disabling memory and adding a banned word | Reading settings returned an empty word list and restored the default cloud-saving flag. This demonstrates configuration loss. No background send was needed. | Distinguish initial setup from damaged or unreadable files. Preserve the last valid policy or suspend sends and automation. |

### 9. Titles and properties cross the boundary without the normal filter

- A hidden page's UUID produced an error containing its title. [get_block](../core/src/tools/graph-outline-tools.ts#L201) delegates to a page lookup before checking the page's visibility. Return the same UUID-only result for absent and inaccessible nodes.
- A visible block's hidden wiki link was redacted on direct read. A second block referencing the visible one exposed the nested name through [reference title expansion](../core/src/tools/graph-read-rendering.ts#L150). Escaping the brackets preserves the sensitive name.
- A private property definition vanished from the property list but its name and value appeared on a readable holder through [propertyLines](../core/src/tools/graph-read-rendering.ts#L212). Treat the definition as protected metadata unless documented otherwise.
- A fake cloud summarizer received a hidden page name from a visible memory line that normal `get_block` redacted. [MemoryEntries](../orchestrator/src/tools/graph-write-tools/memory-entries.ts#L48) returns raw titles and parent titles to the [background snapshot](../orchestrator/src/memory/chat-memory/cards.ts#L30).

Use one audience-aware renderer for references, metadata, memory, summaries and labels. Omit unresolved references and guard nested rendering against cycles.

### 10. Banned-word checks miss parts of model input

The [README](../README.md#L368) promises coverage of everything a model receives. Four independent checks found gaps.

| Route                                                                       | What reached the boundary                                                                                                                                                           | Recommended change                                                                                                               |
| --------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------- |
| [API composition](../orchestrator/src/providers/api-provider/index.ts#L200) | Typed text, attached text-file content and chat instructions contained the banned term. These were deliberate inputs.                                                               | Review assembled text across providers, including follow-ups and replayed history. Explain any intentional exemptions in the UI. |
| [Content review](../core/src/approvals/content-review.ts#L327)              | A regex matching two adjacent lines passed through when neither unit matched by itself.                                                                                             | Map full-text matches to all contributing units. Verify the final joined text.                                                   |
| [CLI errors](../orchestrator/src/graph/graph-reader/index.ts#L371)          | A simulated CLI diagnostic containing a banned marker appeared verbatim in the [tool error result](../core/src/tools/tool-runner.ts#L334). Actual impact depends on the diagnostic. | Return safe error codes to the model. Keep raw details out of model-visible errors and logs.                                     |
| [Images](../core/src/tools/graph-outline-tools.ts#L168)                     | A stub image from a banned source was withheld on a long read, then returned when truncation hid its text from review.                                                              | Select media only from retained, authorized and reviewed sources. Require separate consent for opaque content.                   |

### 11. Connected apps can read archived panel data

The [MCP endpoint](../orchestrator/src/mcp/mcp-endpoint/index.ts#L54) hides dedicated memory and past-chat tools. Ordinary `get_page` returned both a synthetic memory and the full archived user message from graph-visible pages. This involves explicit tool calls and saved pages. It does not demonstrate access to arbitrary live chats, account credentials or the panel's global prompt.

This conflicts with a reasonable reading of the [connected-app guidance](../README.md#L159). Enforce the intended restriction by client and source on generic reads, references, search and attachments. Explain the reach of existing copies. The separate [local-chat saving option](MEMORY-REFACTORING.md#L18) deliberately permits sharing those chats with all models when enabled. Keep it off for sensitive work.

## Verification and remaining limits

- Existing Node suites passed with isolated provider directories. Core passed 21, plugin 533 and Orchestrator 601, for **1,155 total**. `npm run typecheck` passed. `npm run lint` reported **506 errors** in the existing TypeScript tree.
- Two [chat deletion tests](../orchestrator/test/chat-memory.test.ts#L341) initially raised `AbortError` while [reading Codex session metadata](../orchestrator/src/providers/codex-cli-provider/codex-session-files.ts#L57) using the default provider environment. Both passed with temporary `CODEX_HOME` and `CLAUDE_CONFIG_DIR`. A synthetic compressed-session check did not reproduce the abort. Isolate provider homes in fixtures and investigate separately before attributing a cause.
- The review followed plugin and helper handoff, shared policy and rendering, Orchestrator API and CLI paths, local model selection, MCP, automation, approvals, writes, memory, and retrieval. The focused checks stop at local boundaries. They do not exercise live Logseq, external providers, real media contents, every desktop interaction, provider-side retention or every possible interleaving.
- [Cloud consultation](../orchestrator/src/tools/cloud-consultation/index.ts#L128) intentionally sends a user-approved question. Review the preview for private quotations. [Ollama discovery](../orchestrator/src/providers/ollama-provider/index.ts#L55) filters remote entries. Verify model locality again at dispatch if the catalog changes. Neither is counted as a reproduced leak.
- Before re-enabling cloud access, run the offline checks after fixes, promote them into the relevant suites, and repeat the same synthetic cases at each API and CLI serialization boundary. Include queued work, graph changes, restarts, edits after approval and existing archives. Verify authorized content still arrives as well as checking that protected markers stay absent.
