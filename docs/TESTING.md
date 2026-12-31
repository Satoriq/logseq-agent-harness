# Testing Logseq AI

Use the repository root for the commands below. [Dated decisions](PLAN.md) explain past regressions
and identify the versions involved. Use `git log -p -- docs/TESTING.md` for a checklist from an older
release. Version numbers in those checklists describe the builds tested at the time.

## Automated checks

Development uses **Node 26+**. On a fresh checkout, install the root and plugin dependencies with
`npm ci --ignore-scripts` and `npm --prefix plugin ci --ignore-scripts`. The Orchestrator runs its TypeScript directly.

```sh
npm run verify
npm run test:core
npm --prefix orchestrator test
npm --prefix plugin test
npm --prefix plugin run build
npm --prefix plugin run release:check
```

- `verify` runs lint, formatting and type checks. The unit suites run separately. Orchestrator HTTP tests
  open loopback listeners. A `listen EPERM` failure can mean the test environment blocks local sockets.
- `build` replaces generated files under `plugin/`, including the staged Orchestrator, core and helper.
  Run it before loading the unpacked plugin or checking release contents.
- `npm --prefix plugin run test:ui` runs the Playwright harness using local Chromium. Check both themes,
  narrow and wide layouts, keyboard focus and reduced motion. Review image differences before updating
  snapshots. [CI](../.github/workflows/ci.yml) runs the unit, build, packaging and desktop setup checks.
- `npm run test:privacy` covers data paths in all three source roots. `node --test docs/check-privacy.mjs`
  runs the [offline privacy audit](PRIVACY-REVIEW.md) on its own. Use synthetic data and fake adapters
  to exercise refusal paths before trying a live provider.
- [Evaluation suites](../plugin/evals/README.md) compare retrieval, tools and agent answers. Some
  download models, create a practice graph or consume provider quota. Read the individual suite’s
  requirements first. The [five search probes](research/WORKFLOW-LAB.md#reproduce-the-code-observations)
  run offline.

### Focused tests

Pass one or more files to the Node test runner. For example, after changing note retrieval, run

```sh
node --test --test-timeout=60000 core/test/word-excerpt.test.ts orchestrator/test/search-coverage.test.ts \
  orchestrator/test/panel-note-search.test.ts plugin/test/native-rag.test.ts plugin/test/automatic-note-search.test.ts
```

The table uses paths relative to each component’s `test/` directory. Append `.test.ts` to each name.

| Area                    | Orchestrator                                                                                                     | Plugin                                                                                               |
| ----------------------- | ---------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------- |
| Startup and terms       | `background-service`, `agent`, `mcp-clients`                                                               | `terms-record`, `orchestrator-setup`, `settings-cards`                                                     |
| Graph and policy        | `graph-root`, `graph-follow`, `privacy-lists`, `cloud-readers`                                             | `orchestrator-privacy-sync`, `core-privacy-policy`, `plugin-privacy-snapshot-store`                        |
| Tools and edits         | `write`, `offered-tools`, `read-results`, `message-review`                                                 | `plugin-read-only-tools`, `plugin-engine-sdk-insert-writer`, `plugin-engine-reviewed-metadata-write` |
| Prompts                 | `system-prompts`, `rules`                                                                                  | `pluginsettings`, `settings-cards`                                                                   |
| Sessions and delegation | `codex-app-server`, `kept-codex-home`, `claude`, `codex-subagent`, `agent-message-review`, `continue-mode` | `model-menu`, `model-controls-view`, `chat-event-stream`                                             |
| Search and history      | `word-search`, `chat-search`, `chat-memory`, `past-chat-search`, `review-memory`                           | `native-rag-hit-ranking`, `picture-search`, `past-chats`, `context-blocks`                           |
| Projects                | `project-rules`, `project-import`, `project-records`, `project-chats`, `project-apps`, `investigations`    | `projects`, `agent-instructions`, `picked-files`, `skills-page`                                      |
| Background work         | `worker`, `mention-servers`, `jobs`, `task-jobs`                                                           | `orchestrator-ai-relay`, `native-ai-automation`, `jobs-panel`                                              |
| MCP and keys            | `mcp-servers`, `mcp-sign-in`, `connected-app-access`, `api-keys`                                           | `mcp-server-input-check`, `app-access`, `keys`                                                       |
| Helper and diagnostics  | `helper-app-install`, `helper-app-supervision`, `error-document`                                           | `helper-shortcut-combination`, `error-reports`, `banned-browser-apis`                                |

## Desktop checks

**Use the Demo graph with invented data.** Several checks write notes, change settings or call models.
Confirm the graph name and folder in the active window before loading the plugin and again before writes.
Use fresh test chats and disposable pages. Record initial settings and restore them after each check.
Only exercise integrations, installs and paid calls available for the test. Record skipped checks separately.

### Load the build and connect

1. Build the plugin, enable Developer mode in Logseq Desktop and load the unpacked `plugin/` folder
   or reload it. On first use verify the terms appear before commands, the panel or background work.
   Check acceptance persists across reloads.
2. Open **Plugin settings → Orchestrator service**. With no service installed, verify browser-local settings
   are available while the Orchestrator is off. Choose **Start** for a session or **Connect** for an existing
   process. Match the [running versions](HANDOFF.md#local-diagnostics) to the checkout.
3. With no turns active, restart the Orchestrator and check that the panel reconnects, restores its event
   stream and syncs the active graph. In an isolated session, disconnect all clients with no jobs
   pending and verify idle shutdown after three minutes. Login services follow a separate lifecycle.
4. For installer changes, use clean test accounts on each platform. Exercise the background launcher,
   terminal fallback, copied command, install over an existing session, reinstall and uninstall.
   Check service ownership, retained chats, logs and startup registration against the
   [platform guide](GUIDE.md#starting-the-orchestrator). For two same-named sandbox graphs, give each a
   distinct marker and verify reads follow the active window’s data folder.

### Panel and conversation

1. Open two tabs and split the workspace. Change model and effort in one tab, send a message and
   queue a second. Check reply order, cancellation and restored history after reload. Switch engines
   and verify text transfer and the sharing prompt before giving a cloud provider local history.
2. Attach a selected block and a page, preview the context and cancel. Verify the draft is intact.
   Send with full page text enabled. Check the one-shot setting resets when the message is accepted
   and the explicitly pinned block survives navigation until removed.
3. Check **Context** and the activity list in narrow and wide panels with a large font. Dates,
   action icons and text should stay visible. Reopen a finished chat and check completed reviews
   start folded. Open floating chat, return it to Logseq and verify the same selected tab.
4. Open plugin settings twice. API key rows should remain stable while changing another field.
   Check a refused key with the fake API tests. Keep credentials out of screenshots.
5. Confirm the UI omits pinned answers and journal summaries and the model tool list omits
   `query_graph` and `show_graph_tree` while the [pause flags](../core/src/contracts/paused-features.ts)
   are set. Pinning a context block is a separate feature.
6. Ask an Orchestrator model for a long reply. While it is written, open the same chat from the list of chats
   in a second tab. The text from before should stay, the rest should follow, and no part may show twice.
   Offline: `cd plugin && node --test test/chat-stream.test.ts test/chat-event-stream.test.ts`.
7. Ask Codex something that needs a few searches and page reads, for example to compare two pages. While it works,
   the card should show short texts, and between them the steps as one line, such as **Search, Read · 3 actions**.
   Click such a line: its steps open. When the answer is there, the card folds to **Activity · … · … actions**, and the
   answer does not repeat the notes. Click **Activity** to read them again. Close Logseq, open it and the same chat:
   the texts are still there. Ask the same of Claude at **High** effort: its thoughts stand in the same place.
   Then click the gear left of **Context**:
   each of the six switches should change this reply and the older ones at once, and in the other tabs.
   Reload Logseq: the choices stay. **Plugin settings** no longer has the section **What a reply shows**.
   In the Logseq AI app the gear works too, with choices of its own.
   Offline: `cd plugin && node --test test/activity-settings.test.ts` and
   `cd orchestrator && node --test --test-timeout=60000 test/codex-app-server.test.ts test/chat-options.test.ts test/transcript.test.ts`.

8. Look at the header docked, floating and in the app, in both themes. It has no title, and the first icon lines up with
   the tabs. In the graph "Demo" the Continue counts read **3 / 1 / 2 / 3**: orange, red, blinking grey and
   green. The list uses the same colors. In a graph without Continue chats all four are grey zeros. Tabs share one rounded shape, and the
   selected one is stronger.
   Then look at the dot before the name of each tab. Ask something: it blinks grey. Ask for a change with
   auto-approve off: it is orange while the card waits, and red when a banned word is asked about or the reply fails.
   Go to another tab before the reply ends: the first tab turns green, and the dot goes away when you open that chat.
   Open enough tabs to scroll the row, and scroll that tab away: a blinking red, orange or green dot stands in the
   corner of the arrow on its side. Point at a tab: the **X** appears over the end of its name.
   Offline: `cd plugin && npx playwright test -c playwright.config.ts -g "Continue|floating|tab"` and
   `node --test test/chat-status.test.ts test/tab-strip.test.ts`.

9. Open a reply with several changes. Click **… changes** twice, then **Activity**, then the head line of the card. Each
   should grow and shrink evenly: all rows come and go together, and nothing blinks or jumps at the end. Ask for a few
   changes with auto-approve on: older rows fold away as new ones arrive, and the list folds one second after the last.
   Scroll the chat: text fades out just before the tabs.
   Offline: `cd plugin && npx playwright test -c playwright.config.ts -g "open and close evenly"`.

### Search and citations

1. On a **Kitchen** page add “Decision — oak floor because it can be sanded”. In today’s journal
   add “[[Kitchen]] — oak is too expensive, we chose laminate”. Ask which floor was chosen.
   Check both citations, the backlink and the distinction between the earlier and later decision.
2. Put “The plumber gets 480 euros” in the middle of a block longer than 1,000 characters.
   Ask for a word search for “plumber euros”. Check the excerpt surrounds the matching words.
   Repeat with examples in Ukrainian, Chinese and Japanese. Word search should work without an index.
   In **Demo**, add “Oak shelf” and then four blocks “Renovation, part 1” to “part 4”. In a new chat ask for a word search
   for “renovation oak”: “Oak shelf” comes first. Then add ten blocks “Oak” with the tag
   `#private` and repeat with a cloud model in another new chat: the order stays the same.
   Offline: `node --test --test-timeout=60000 orchestrator/test/word-search.test.ts`.
3. Build the [note index](GUIDE.md#note-search). Interrupt and resume the build, edit one block
   and check that it refreshes. A regular Orchestrator message should start without automatic matches.
   Request a search and inspect activity for meaning and word searches. Check the fallbacks when the
   plugin is unavailable. A browser-local question can get matches automatically.
4. In **Context → Note search scope**, choose journals, a project and a date range in turn. Confirm
   matches respect the filters in this tab. Reset and repeat. In a chat of a project, **Projects** should
   start on **All notes** and name each project once. A search there should find a note outside the project. Check **Prefer notes from different
   pages** is under **Search results**, not **Note search (RAG)**, and starts off. Under **Note search (RAG)**, change both **Similarity threshold** settings and **Most pictures per search** without rebuilding.
   Zero pictures should suppress search pictures while still allowing explicit image attachments.
5. Try a searchable PDF and one with a scanned page. With banned words enabled, check the review
   names uncheckable pages. Deny the file and verify it stays out. Use the offline tests for the
   actual provider payload. Check a graph image larger than 4 MiB separately from search limits.

6. Build the note index and have a finished Orchestrator chat about an invented subject, such as repairing
   a kayak with epoxy. Switch to another chat so it is saved on **AI chats memory** and wait 20 seconds.
   In a new chat ask for a search about fixing a small boat. The summary or your question from the kayak chat should
   stand among the notes, a question with the beginning of its answer, and other answers after all notes. Ask what
   else was said there: the AI should open the chat with **read_past_chats**. Set **Most past AI answers per search**
   to 0: no separate answers come. Turn **Search past chats with the notes** off and repeat in a new chat: summaries
   and questions are gone. Turn both on again, and under
   **Context → Note search scope** pick a project that the kayak chat doesn't belong to: nothing of it comes. Move the kayak
   chat to that project and repeat: it is found. In Claude Desktop, Codex or ChatGPT, connected to the whole graph, the
   same search finds it. In Claude Code or Codex, connected to a project, it finds it only if the chat belongs to that
   project, or as far as **Saved chats** allows. Ask `@ai` with an Ollama model, a job and a browser-local chat about the kayak:
   each finds it. Turn off its **Allow … to access chat history** and repeat: nothing comes, not even for the page
   **AI chats memory** by name. Continue the kayak chat on another day and let it be saved again: its heading **Full chat**
   names both days, and asking for the chats of either day finds it. In a new chat ask for a word that stands only in a message of the kayak chat: **search_blocks** finds it with both index switches off. The same rules
   run offline:

   ```sh
   node --test --test-timeout=60000 orchestrator/test/past-chat-search.test.ts plugin/test/past-chats.test.ts
   ```

7. Paste two pictures into a journal page of **Demo**. Ask “show me the pictures from this day in chat”. Each one should
   stand in the reply with its description and number, a click should show it full screen (Escape or another click
   closes it), and its number should open its block. Then ask what is in the
   pictures: previews of the cited ones stand under the reply. Ask the model to show
   `![x](https://example.com/x.png)`: only “[image: x]” may appear. With the picture index built, search for what a
   picture shows. Switch chats and back: the pictures are still there. The same rules run offline:

   ```sh
   node --test core/test/picture-block.test.ts orchestrator/test/panel-note-search.test.ts plugin/test/picture-search.test.ts
   npm --prefix plugin run test:ui -- -g picture
   ```

#### Whole-sentence note pieces (plugin 0.1.308)

1. Run `npm --prefix plugin run build`, reload the plugin in **Demo** and restart the Orchestrator. **Note search (RAG)** asks for
   one rebuild. Rebuild the index, then reload the plugin: the request is gone.
2. Add a block of four or five sentences, about 400 characters, without a full stop at its end. Name something in the last
   sentence only. Wait half a minute and ask about it in a new chat: the whole block is found.
3. Do the same with a block of several lines (**Shift+Enter**) without full stops.

Automated: `node --test core/test/rag-body-parts.test.ts plugin/test/sentence-pieces.test.ts plugin/test/native-rag.test.ts`

### Privacy and change review

1. Verify the graph hides `#private` from cloud models. Make `#Session` extend it, and create an
   unrelated `#Rehearsal` tag. Add “She offered 5000” and “She offered tea” with those tags
   respectively. Cloud search should return only tea. Local search should find both. Removing
   a protective tag via a model should fail. Repeat with both local and cloud hiding enabled.
2. Hide an indexed block and delete another. Repeat the search with fresh chats. Inspect results,
   related children, titles, properties and citations for stale text. Switch graphs during a pending
   read or approval and check it cannot complete against the other graph.
3. Add an invented banned phrase to a note, attachment and chat instruction. Review each path.
   Deny, accept, then change the text or recipient. Acceptance must stay scoped to the approved
   content and recipient. Directly typed chat messages are exempt.
4. With automatic approvals off, propose adding a block. Deny once, then approve a new request
   and verify its target and AI tag. Try Undo where offered. Edit the target manually while an
   update card is pending and verify a stale proposal cannot silently overwrite the edit.
5. Test add, edit and delete permissions separately in the sandbox. Check the cancellation window
   for automatic edits and deletions. A warning should still require review. A local model writing
   into cloud-readable notes should show a disclosure warning. **Allow for this chat** must leave
   normal approval requirements intact. Check a second chat and a restarted session.
6. In **Settings → Plugins → Logseq AI → Chat models on this computer**, the models go from small to big (Qwen3 0.6B,
   Qwen3.5 0.8B, Qwen3.5 2B), each with its approximate RAM. For a browser-local model, check every proposed write requires a card. Append a link to an
   existing page and a tag in a multi-block outline. Open the resulting references in Logseq.
   Test create, rename, move, metadata and removal only on disposable targets.

### Models, modes and connected services

1. Test `/plan` on a proposed edit with web on and the search mode Kraken. Confirm it can read but cannot
   write or search the web. Follow with a normal message. For `/goal` check progress, run limits
   and Stop.

   Then check the **Search** button beside the globe, in the graph Demo:
   - Pick **Kraken**, ask about linked pages, and see the step "following links with Kraken" before the answer. The next
     message uses it too. Pick **Normal** and the step is gone.
   - Set **Notes per search** to 1 and **Searches by meaning** to 3 in one chat. Its answer shows at least three searches
     with one note each, and none is refused. A second chat still has 6 and **No minimum**. **Kraken** shows 4 searches by
     meaning, 6 web searches and 8 web pages. Close and open the tab: the first chat still has its numbers.
   - **+ Add new mode**, name it, change a number, press **Save to “…”** and tick **Default**. A new chat starts with it, and
     the chats from before don't change.
   - A new Normal chat has **Links up** and **Links down** at 1, and Kraken at 2. Ask about a linked page: the steps show
     its backlinks and a page it links to. No step says that a page was refused.
   - Turn on the search agent with **Only my question** and **Only a summary**. The report in the steps is short.

   ```sh
   node --test core/test/search-settings.test.ts plugin/test/search-modes.test.ts
   cd orchestrator && node --test --test-timeout=60000 test/search-settings.test.ts test/kraken.test.ts test/chat-options.test.ts
   cd plugin && npx playwright test -c playwright.config.ts -g "how a chat searches"
   ```

2. Send `/steer focus on dates` during an active Codex App Server turn. Ordinary messages queue.
   Check the compatibility-mode explanation using `codex-app-server` tests. Verify reuse and
   retirement of the isolated home with `kept-codex-home`, without inspecting real session text.
3. Exercise [Continue](GUIDE.md#continue-mode) with fake provider limits. This uses no quota:

   ```sh
   node --test --test-timeout=60000 orchestrator/test/continue-mode.test.ts orchestrator/test/claude.test.ts
   node --test --test-timeout=30000 --test-name-pattern="Continue" docs/check-privacy.mjs
   cd plugin && npx playwright test -c playwright.config.ts -g "Continue"
   ```

   For **Who checks progress**, choose **Different model** in a Claude chat in **Demo** and ask for a short list. The chat
   says “Checking the answer with Codex”. Choose **Current model** and send again: it names Claude. **Preview context**
   warns that Codex receives the answers only in the first case.

   Then try it in **Demo**, where the circular arrows also show sample chats. Turn on Continue and ask for three new
   blocks. Approve them: the entry in the activity list turns green and its summary names what was checked. Ask again and
   decline one card: the entry turns amber and nothing more is sent. During a real limit wait, restart the Orchestrator from
   **Engine**: the chat says that Continue is still waiting. Press **Stop**: the entry disappears and stays away after
   another restart.

4. Ask for a subagent to investigate Kitchen. Verify its activity and citations. Repeat it on Codex: the step
   **Ask Logseq subagent** shows around the pages it reads, and **Stop** ends both. The matching tests:
   `node --test --test-timeout=60000 orchestrator/test/codex-subagent.test.ts`. Use the
   message-review tests for cross-session refusals:
   `node --test --test-timeout=60000 orchestrator/test/agent-message-review.test.ts`. On Claude Code check the experimental
   [Ultracode](../README.md#ultracode-experimental) label and help link. A live workflow costs
   extra quota. If testing one, reject its proposed edit and confirm nothing was written.
5. Test the two MCP directions separately. For a client using the Orchestrator, check cloud filtering,
   default approval cards and revocation. For a chat calling a test server, verify the exact
   arguments, Deny and **Allow for this chat**. Try a different server, switch between local and
   cloud, and restart. A banned word should still require review. Check malformed URLs and a
   rejected token with the test server.
6. Test the connection buttons in **Settings → Plugins → Logseq AI → Connected apps**, with **Demo** open in Logseq.
   - **Claude Desktop:** press **Connect "Demo"**. A line **Demo** `logseq-Demo` appears and says that it waits for the
     app. A line `logseq-ai` from an older version is gone. Quit Claude Desktop and open it again: within a few seconds
     the line says **The app is open**, without a reload. Ask "Search for test in Demo": the line then shows when it was
     last used. Quit it: the line changes back within three minutes.
   - **One connection for each graph:** open a second graph in the same window and press **Connect "…"** with its name.
     Quit Claude Desktop and open it again. It lists two servers.
     1. Ask for something in the second graph: it answers. The line of Demo says **Paused while this window shows "…"**.
     2. Ask "Search for test in Demo". It says that this connection is only for Demo and that nothing was read.
     3. Open Demo again. The same question works, and the other graph's line is paused.
     4. Press **Disconnect** on one line: the other one stays and still works.
     - Offline: `node --test --test-timeout=60000 orchestrator/test/graph-connections.test.ts`.
   - Press **Disconnect** on the line of Demo and ask again in the app: it must fail.
   - **Codex:** the same. `~/.codex/config.toml` keeps your other settings, and its old version is next to it.
   - **ChatGPT site, connecting:** paste a tunnel id into the key field: it lands in the id field. Paste the key: the row
     says that it downloads and checks OpenAI's tunnel program, and then connects without another click. The data folder
     has `tunnel-client/<version>/tunnel-client` and nothing else in it. **Copy id and open ChatGPT** opens the plugins
     page, and the id can be pasted there. After ChatGPT has used a tool, the text about the last step is gone.
     - Offline: `node --test --test-timeout=60000 orchestrator/test/tunnel-program.test.ts`. To compare the pin with GitHub:
       `node plugin/scripts/pin-tunnel-client.mjs --check`.
   - **ChatGPT site:** follow [the guide](GUIDE.md#chatgpt-through-openais-tunnel). First paste a wrong key: the row says
     that OpenAI refused it. With the right one it says **Connected to OpenAI**. On chatgpt.com ask for "test" as above.
     Check that a `#private` block is not found, and that a proposed edit shows a card named **ChatGPT**. Restart the
     Orchestrator: the row is connected again by itself. Open another graph and press **Use "…" instead**: ChatGPT now has that
     graph and not Demo. **Disconnect**, ask again: it must fail.
   - Stop the Orchestrator: the card says that it is not answering, and shows no old state.
   - **The right graph:** ask the app to add a line to today's journal page. The approval card in the panel says
     `graph "Demo", page "…"`. Press **Reject** if it names another graph.
   - **One window:** open a second Logseq window with another graph. Reload the plugin in both after an update, first in
     the window that should have the Orchestrator.
     1. In the second window, **Settings → Plugins → Logseq AI → Orchestrator service** says **On, but it works with the window
        that shows "Demo"**. Its panel lists no Claude, Codex or Ollama models.
     2. Ask Claude Desktop or Codex to search in Demo, a few times, and use the second window meanwhile. The answers stay
        about Demo.
     3. Open another graph in the Demo window and ask the app about Demo. It says that the connection is only for Demo and
        that another graph is open. In Demo's line under **Connected apps** you read the time, "was refused" and the name
        of the open graph. Go back to Demo and ask again: it answers, and the reason is gone from the line.
     4. Close the panel in the second window and open it with the **AI** button. Its models appear, because the Orchestrator moved
        there. Ask "Which graph is open?": it names the second window's graph. Within half a minute the first window says
        that the Orchestrator works with the other window.
     - Close and open the panel in the Demo window: the Orchestrator is back in Demo.
     - Open the Logseq AI app from the panel in Demo and ask it the same: Demo. Then do it from the second window.
     - Leave both panels open and restart the second Logseq. Its panel opens by itself, and the Orchestrator moves there. A few minutes
       of waiting must not move it back: the Demo window says that the Orchestrator works with the other one.
     - In **Settings → Plugins → Logseq AI → Orchestrator service** and in the panel's **Engine** window, **Graph of the Orchestrator**
       names the graph that has the Orchestrator. Choose the graph of the other window in each of them. Within a few seconds the
       Orchestrator is there; a window in the background can take a minute. Close the second window: after about two minutes its
       graph is gone from the list, and with one graph left the list is locked and says how to get another one.
     - **Use in this window** and the command **Logseq AI: Use the Orchestrator in this window** still move it too.
     5. Restart the Orchestrator, then restart the Logseq that has Demo: Demo has the Orchestrator again without a click. When it opens
        with another graph and a closed panel, the Orchestrator waits until you open the panel or choose the graph.
     6. In Demo, put a test page on the **None** list. Open another graph in that window, go back to Demo and at once ask
        Claude Desktop for that page. It answers that the page is hidden or not found, or that Logseq has not sent the
        privacy lists yet. It never shows the text.
     - Offline: `node --test --test-timeout=60000 orchestrator/test/connected-window.test.ts orchestrator/test/graph-follow.test.ts plugin/test/orchestrator-window.test.ts plugin/test/orchestrator-service.test.ts plugin/test/panel-host.test.ts plugin/test/helper-app-link.test.ts`
       and, from `plugin/`, `npx playwright test -c playwright.config.ts -g "another window"`.
   - Offline: `node --test --test-timeout=60000 orchestrator/test/connected-apps.test.ts orchestrator/test/chatgpt-tunnel.test.ts` and,
     from `plugin/`, `npx playwright test -c playwright.config.ts -g "connected apps card"`.
7. Test the choice of system prompt with **Demo** open and a Claude, Codex, Ollama or API model.
   - Open **Settings → Plugins → Logseq AI**. **System prompt** is the first section, and **Thinking companion** is chosen
     unless you changed it. The choices are there as soon as the page opens. Press **Read this prompt**: the window shows the whole text, with a section “Thinking
     together”, and the text can't be edited. Scroll it to the end with the trackpad or mouse wheel. Close it with **Close** or Esc.
   - Choose **Task assistant** and read it again: the section is now “Getting things done”, and the rules after it are the
     same. Reload Logseq: the choice is still there.
   - In one chat send “I promised Anna the menu by Friday.” once with each prompt. The task assistant should offer to
     make it a task. This is a tendency of the model, not a fixed result.
   - In the panel open **Global prompt** and unfold **System prompt**. Its title names the chosen prompt. Add a line and
     save, then choose another prompt in the settings and open it again: your line is only in the first one. Go
     back and restore the built-in text.
   - Stop the Orchestrator while the settings are open: the card says that it is not answering and hides the choices. Start it:
     they come back within about five seconds.
   - Choose **Thinking companion** again when you are done.
   - Offline: `node --test --test-timeout=60000 orchestrator/test/system-prompts.test.ts orchestrator/test/rules.test.ts` and, from
     `plugin/`, `npx playwright test -c playwright.config.ts -g "system prompt"`.

### Projects, skills and memory

1. Select several skills, filter the menu, remove one chip and check the next message uses only
   those still selected. Edit a disposable skill on **AI skills** and verify the change survives
   reload. Bundled skills should not be duplicated.
2. Create a **Garden** project. Change **Agent instruction** on **Goals** to “Write every goal as
   a question.” Ask to add “tomatoes by July”. Check the proposed wording. Add a custom field with
   its own instruction and verify scope. Plain pasted `Agent instruction::` text under **Notes**
   must remain content. Changes to real instructions require review even with auto-approval.
   Then choose **+ → Project… → Edit instructions…**, write “Answer in two sentences” and save.
   The next answer in a chat of Garden has two sentences, and the page shows no new line. Save an
   empty text and check that the next answer is free again.
3. Leave the project and verify its instructions disappear from the next chat context. Test
   **Look for newer notes…** against a dated decision. Verify independent Claude Code and Codex
   connection settings, project scope, each choice under **Saved chats** (with **All chats** the
   app finds a chat of another project, unless that project has **None**) and revoking one client.
   The dialog explains the connection in five steps. Ask Kraken and `/plan` about a past chat by meaning: both find it.
4. Import multiple synthetic transcripts and documents, including a title-only Markdown file.
   Check the preview, unchanged reimport, plain-text links and preserved transcript. Generate
   meeting notes and check the meeting date, source quotes and optional project chat.
5. Start an investigation with **Count notes**, pause it, reload, then resume. Check every quoted
   block against its source. Repeat with a private source and with a graph mismatch.
6. Use a disposable cloud-only Orchestrator chat and switch chats. Verify its archive, summary and
   search by subject. Local and mixed chats should stay out by default. Check banned-word warnings,
   both deletion choices and retained archives. Test `/review-memory` and refuse a suggestion.
   Confirm a pending background suggestion survives restart and shortening requires review.

### Mentions, jobs, voice and diagnostics

1. Write `@ai` in a block and a comment. Edit a request before completion and check that a stale
   answer is withheld. Claude and Codex quick replies should receive only the question. Check
   switching models and turning mentions off. For a local reply, inspect visibility and inert text.
2. Run a one-time job and a note-triggered job. Restart the Orchestrator while idle and repeat the note
   edit. Check for exactly one run. For **Custom rule**, generate a block rule and preview it without
   starting a job. Refine it to target a page. Check the summary and answer destination. Open
   **View or edit code** and verify a manual change clears the earlier preview. Undo a match before
   the job starts and check it stays canceled after a restart. Edit an older job without replacing
   its saved rule and check that its delay stays the same.
   In **Jobs**, press **Edit prompt for all jobs** and paste a text longer than the window. Scroll it up and down
   with the trackpad or mouse wheel, then press **Cancel**. Do the same in **What the AI should do** of a new job.
   Offline, from `plugin/`: `npx playwright test -c playwright.config.ts -g "scrolls with the wheel|prompt editor saves"`.
3. Set a `#job` task to **Doing**. Check its own model, change permissions, web warning, daily
   cap and **Write results under the task** setting. Verify its chat remains available with
   result posting off. Stop the Orchestrator and check no further work starts.
4. With an installed speech model, dictate a short phrase. Verify it lands in the draft. Test
   denial of microphone access and model release. For the [helper app](GUIDE.md#the-logseq-ai-app),
   check both shortcuts, the optional voice combination, tray behavior and search with Logseq
   open and closed. Confirm the helper cannot change keys or Orchestrator installation.
5. On an error, open **How to report** and check the time, versions and relevant log lines.
   Use an invented marker and verify the copied report excludes chat and note text. Test the
   offline Orchestrator case and subsequent reconnect. See [local diagnostics](HANDOFF.md#local-diagnostics).
