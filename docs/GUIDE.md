# User guide

Start with the [installation steps](../README.md#quick-start). Use this guide to choose what a model can read, how it runs and what gets saved.

- [Starting the Orchestrator](#starting-the-orchestrator)
- [Models](#models)
- [Helpers and tools](#helpers-and-tools): MCP servers, search modes and Kraken, subagents
- [Note search](#note-search)
- [Claude Desktop through MCP](#claude-desktop-through-mcp)
- [ChatGPT through OpenAI's tunnel](#chatgpt-through-openais-tunnel)
- [Everything in the panel](#everything-in-the-panel)
- [Projects and connected apps](#projects-and-connected-apps)
- [Memory and saved chats](#memory-and-saved-chats)
- [Jobs and tasks](#jobs-and-tasks)
- [Long chats and limits](#long-chats-and-limits)
- [The Logseq AI app](#the-logseq-ai-app)
- [Voice models and the microphone](#voice-models-and-the-microphone)
- [Local models on Linux](#local-models-on-linux)
- [Warning diagnostics](#warning-diagnostics)

For what reaches a model and what doesn't, see [Privacy, data, and control](../README.md#privacy-data-and-control).

## Starting the Orchestrator

Once you accept the first-run terms, the plugin checks for a running Orchestrator.
Open **Plugin settings → Orchestrator service** or **Engine**. Choose **Start** for one session.
Use **Connect** if an Orchestrator is already running. Browser-local models work with the Orchestrator off.

1. Logseq opens a launcher from the installed plugin folder. It tries to run the bundled Orchestrator in the
   background. A system confirmation or a brief console window can still appear.
2. If the launcher fails or never starts, Logseq tries the same action in a terminal. It waits for an installer
   that is already working. Both attempts use Logseq’s own runtime or an existing Node 24+ installation.
3. If both attempts fail, choose **Copy setup command**. Review the path, paste the command into Terminal
   or PowerShell, and press Enter. The panel shows the command even when clipboard access fails. Only the
   manual command on Windows or Linux can download a missing Node runtime from nodejs.org. It checks the
   SHA-256 checksum before installation. Follow your device’s security policy if scripts are blocked.

| System  | Background attempt                               | Terminal fallback                                       | Optional login startup                |
| ------- | ------------------------------------------------ | ------------------------------------------------------- | ------------------------------------- |
| macOS   | Bundled `.app`                                   | `.command` in Terminal                                  | User LaunchAgent                      |
| Windows | `.cmd` with hidden PowerShell                    | Visible console with PowerShell 7 or Windows PowerShell | User Startup folder                   |
| Linux   | Temporary desktop handler for `logseq-ai-setup:` | Same script with a desktop terminal                     | User systemd service or XDG autostart |

Linux may ask you to approve the local link. It always points to a fixed script. On desktops without link
or terminal support, use the copied command. On macOS, Gatekeeper can block both unsigned launchers
in a browser download. You can inspect the bundled scripts before using the copied command.

The panel writes a one-time pairing request beside the bundled Orchestrator and connects over loopback.
Logseq windows share the same process. A session ends after three minutes without an authenticated
client or active work. Open stdio connections, ongoing requests, model turns and scheduled jobs keep it alive.
**Stop** ends the session immediately.

Choose **Install** only if you want the Orchestrator now and at every login, including when Logseq is closed.
**Uninstall** removes login startup and keeps your chats, settings and downloaded runtime. No administrator
password is needed. After a plugin update the panel restarts an idle session or login service when it can
verify its origin and activity. For older versions without these checks, use **Restart** or **Reinstall**.

If setup fails, review `setup.log` in `~/Library/Application Support/logseq-ai/logs` on macOS,
`~/.local/share/logseq-ai/logs` on Linux or `%LOCALAPPDATA%\LogseqAI` on Windows. Please
[report issues](https://github.com/Satoriq/logseq-agent-harness/issues) with your system version and the error.
Remove private paths and tokens before sharing logs.

### What the Orchestrator does

The Orchestrator runs outside the plugin sandbox. It handles the following work.

- runs Claude Code, Codex and Ollama, and calls configured API providers with keys from the system's
  password store (Keychain, the Linux keyring, or files encrypted by Windows). Without one on Linux or
  Windows, a key is kept in a plain file that only your account can open, and the settings say so;
- reads and changes your graph through the Logseq CLI for those models;
- applies the same privacy rules and banned words before content reaches a model, and shows
  write-approval cards in the panel; and
- serves the Logseq tools to Claude Desktop and Codex over MCP.

It listens only on `127.0.0.1` and the panel authenticates with a per-plugin token. Your privacy
lists are edited in the plugin settings and sent to the Orchestrator for the open graph before each Orchestrator
chat, so both engines enforce the same rules.

## Models

You need only one of these options. For Logseq AI panel chats, open **Plugin settings → Models** to
choose a default, or pick a model per chat from the composer.

| Option                     | What you do                                                                                                                                                                                                                                                                   | How Logseq AI authenticates                                                                                                                                                                                                                                                                                                                      |
| -------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| **Browser-local**          | In **Plugin settings → Chat models on this computer**, tick a chat model (Qwen3.5 0.8B/2B or Qwen3 0.6B). It downloads once; every file is checked against a pinned size and SHA-256. Needs WebGPU: run **Logseq AI: Check GPU readiness** from the Command Palette to check. | Nothing to sign in to. The model runs in a worker inside Logseq, so your notes stay on this computer and the Orchestrator is not involved. These are small models with a short context: they can read notes and propose changes after review. Only Qwen3.5 reads attached images. Browser-local chats have no web search or Orchestrator memory. |
| **Codex**                  | Install the [Codex CLI](https://help.openai.com/en/articles/11369540-using-codex-with-your-chatgpt-plan), run `codex`, and complete the ChatGPT sign-in when prompted.                                                                                                        | The Orchestrator runs your local Codex CLI with its existing ChatGPT/Codex login. It does not ask for an OpenAI API key for this option.                                                                                                                                                                                                         |
| **Claude**                 | In Engine, choose Claude Desktop or the [standalone Claude Code CLI](https://code.claude.com/docs/en/overview). For the standalone CLI, run `claude auth login` if needed.                                                                                                    | On macOS, Linux and Windows, the Orchestrator looks for Claude Desktop’s local Claude Code runtime. Engine shows the selected executable, version and CLI sign-in status. Sign-in to the desktop app alone does not guarantee CLI access.                                                                                                        |
| **Claude Desktop via MCP** | Keep your chat in Claude Desktop and follow the MCP connection steps in [Claude Desktop through MCP](#claude-desktop-through-mcp).                                                                                                                                            | Claude Desktop keeps its own account session; the Orchestrator adds privacy-filtered Logseq tools. This is not a model in the panel picker.                                                                                                                                                                                                      |
| **Ollama**                 | Install/run Ollama and download a tool-capable local model (needs the Orchestrator).                                                                                                                                                                                          | The Orchestrator calls Ollama over loopback. Optional connected services can receive data you approve. When it is running, compatible chat models appear in the model picker.                                                                                                                                                                    |
| **API provider**           | Add your own API key for Anthropic, OpenAI, Google Gemini, xAI, DeepSeek, Mistral, or OpenRouter in **Plugin settings → API keys** (needs the Orchestrator).                                                                                                                  | The Orchestrator handles key storage as described [above](#what-the-orchestrator-does). Keys stay out of plugin settings. API providers appear only after their key is set.                                                                                                                                                                      |

The **Model** menu checks for updates when opened and every 30 seconds while open. The Orchestrator
caches successful CLI and API listings for five minutes. It uses the installed CLIs, local Ollama
and each configured API provider's model endpoint. Catalog requests contain no notes or chat text. When you save an
API key, the Orchestrator checks it with the provider. It rejects a refused key. If the provider is unreachable, saving can still succeed.
New choices keep your current selection intact and use **Auto** effort when supported levels are
unknown. Some providers list IDs without tool capabilities, so availability can still vary by account.
Browser-local models still require an installed, verified package.

If Claude or Codex is missing from the model list, first make sure its CLI works and is signed in
from a normal terminal. Then open **Engine** in the panel (it shows which Codex install the Orchestrator
uses) or run the Orchestrator's `doctor` command to check the CLI path or Logseq integration.

To list detected Claude and Codex installations, run `node orchestrator/scripts/find-model-programs.ts`
from the repository root with Node 24 or newer. It prints local paths and the current selections
without launching the CLIs. Engine uses the same discovery logic. It checks desktop runtimes,
editor extensions, PATH and common package-manager directories on macOS, Windows and Linux.
A background service may have a different PATH from your terminal. For a custom installation,
set `claudeBin` or `codexBin` to the absolute executable path in the Orchestrator’s `config.json`.

## Helpers and tools

**Tools of other services (MCP).** Click **+ → MCP servers → Add server…** under the prompt and give the server's address.
If it needs you to sign in, your browser opens its page; you can also paste a token. A ticked server is connected for all
Claude, Codex, Ollama and API chats. Each call shows a card with the exact text, and nothing is sent until you press
**Send**. **Allow for this chat** sends that call and lets the chat use every tool of that server without asking, until the
Orchestrator restarts. Each call still shows as a card. A call with a word from your banned list always asks. A local model can read
private notes, so it needs its own **Allow for this chat**. No other automatic approval covers these cards. Some services, such as GitHub, need a token or your own registered app
for the sign-in. Servers that you start as a program are not supported.

**How a chat searches.** Press the **Search** button (the magnifier) in an Orchestrator chat. Every change counts
from the next message on, only for this chat, and the chat keeps it. A green dot on the button means that the chat searches
differently from Normal. In **Web**, turn **Web search** on or off for this chat. Switching modes keeps that choice.
Clear a minimum to restore **No minimum**. The numbers of searches and web pages have no maximum.

| Setting                                                   | What it does                                                                                      | Held by                         |
| --------------------------------------------------------- | ------------------------------------------------------------------------------------------------- | ------------------------------- |
| Passes, rephrasings                                       | Rounds of searching, and other wordings of the question                                           | The model is asked              |
| Searches by meaning, searches by words                    | The fewest in one reply, when the answer needs your notes                                         | The model is asked              |
| Notes, pictures, past AI answers, results per word search | The most that one search brings                                                                   | The Orchestrator and the plugin |
| Links up, links down                                      | The fewest levels of backlinks and of links on the page to follow, 0 to 10 or Infinite            | The model is asked              |
| Web searches, web pages                                   | The fewest in one reply, when web search is on and the answer needs it                            | The model is asked              |
| Separate search agent                                     | Another read-only agent on the same model searches first, and your chat gets only what it returns | The Orchestrator                |

Links are counted from the starting pages of each reply: what a search found, what you attached, and pages that you name in
your message. The levels are a minimum: with 1 level down, the model is asked to open pages that a starting page links to, and
it may go further. No page is refused, and 0 leaves links to the model. Normal has 1 up and 1 down, Kraken 2 and 2. The search
agent follows the same numbers by default.

Under **Search agent**, turn on **Specify separate limits for agent** to copy the current note, link and web limits.
Edit the copy under **Agent search limits**. You can collapse it without changing the limits. The main chat keeps
its own settings. Web access still requires **Web search** for the chat
and **Agent searches the web** for the agent. Turn separate limits off to discard the copy and use the chat’s limits again.

With the search agent on, you also choose whether it gets the whole chat or only your question, and whether it returns the
relevant results or only a summary, each with its longest length in tokens. A chat that takes more than 25% of the agent's
context window goes to it as a summary; you can change that number. **Edit prompt** changes the agent's instructions.

**Search modes.** The list at the top changes search settings without changing web access. **Normal** is how chats search without any change.
**Kraken** turns the search agent on, which follows links several levels and finds more connections. It searches in up
to two passes, and is asked for at least 4 searches by meaning, 6 web searches and 8 web pages. It uses many more tokens, and stays on until you pick
another mode. **+ Add new mode** makes your own from the settings of the chat: name it, change it
and press **Save to “…”**. **Use as default for all chats** at the bottom makes the shown mode the one that new chats start with. Chats that you
already started keep their settings when you change or delete a mode. Use **Search** to change Kraken’s limits and the number of past AI answers. The Logseq AI app can pick modes but not change them.

**Subagents in panel chats.** Ask Claude or Codex to “use two subagents to compare my
project notes and report conflicting deadlines.” They can also delegate independent parts
of complex research automatically. Expand the activity steps to see delegation. The main
assistant combines the findings into one reply. Extra calls count toward your plan usage.

Claude Code and Codex can delegate note and plan work to a Logseq assistant. It gets the task and the tools allowed
for that task. The main agent handles personal memory, opening pages, imports and questions to you. The
Orchestrator checks that follow-up messages target a subagent of the same Claude session, and refuses messages to and
from your other Claude Code sessions. In Codex chats subagents work one after another, and each starts anew. Web access depends on the current turn. Graph changes follow the usual review settings.
Background jobs run without subagents. See the separate [Ultracode precautions](../README.md#ultracode-experimental).

## Note search

Open **Plugin settings → Note search** and use the
**Download EmbeddingGemma 2 & build the index** button (or run **Logseq AI: Download embedding model and build RAG**
from the Command Palette). It downloads EmbeddingGemma 2 (316 MB) once, checks every file
against its pinned fingerprint, and builds an index for the open graph inside Logseq. Nothing is
downloaded or indexed without that click, and it needs WebGPU but neither Ollama nor the Orchestrator.

The index stores float16 vectors, visibility markers, hashes and block UUIDs in the plugin's storage for that graph.
Rebuild an older index once to enable its vectors for cloud search. The rebuild reuses unchanged embeddings.

**Piece size.** A block longer than one piece also gets a vector for every few sentences, so that a detail in it can be
found. Sentences are added until a piece reaches the size, 200 characters by default, and the last one stays whole.
A line break and the end of the block count as the end of a sentence.
The plugin creates separate vectors when local and cloud models can read different text in the same block.
A build saves checkpoints and resumes if interrupted. Edited pages are re-indexed when you stop typing.
Search combines semantic matches with BM25F word matches. Browser-local chats warm up the index while you type. Orchestrator chats load it
on demand, so the first search by meaning may take a few seconds.

**Upgrading from Qwen3 search.** Build the EmbeddingGemma 2 index for each graph. A Qwen3
search index uses a different vector space. Choosing a Qwen chat model does not change the search model.

**Pictures.** EmbeddingGemma 2 indexes PNG, JPEG, WebP and GIF files saved in the graph. Allow about three
seconds per picture on the MacBook Air M2 used for testing. Under **Most pictures per search**, choose
how many matching pictures to add as block references. The default is 10. Set it to 0 to leave them out.
This setting applies to search results. Browser-local models get a label for a matching picture.
Each picture follows its block's privacy rules. Banned words are checked in surrounding text only.

**Pictures in replies.** Ask to see pictures from your notes and the panel shows them in the reply. Pictures that
a reply only cites stand as small previews under it, and those that automatic matches found are under **Sources**.
Click a picture to see it full screen, and its number to open its block. The panel reads PNG, JPEG, WebP and GIF files from the open graph itself and never
loads a picture from a web address. The Logseq AI app shows only the description, because it can't reach the graph's files.

**BM25 lexical search.** Each graph builds separate local and cloud word indexes in memory. Tune the influence of
page titles, parent blocks, linked names, tags and children under **BM25 lexical search** in the plugin settings.
Changes apply to the next query. See [word indexing and hybrid ranking](lexical-search.md).

**Hybrid search.** Open the search icon in a chat to change **Word results (BM25F)** and **Gemma results**.
Both default to **No limit**. A block in both lists appears once. With **Filter search results** on, word matches come first, followed by semantic matches, without fusion. With filtering off, **Reciprocal Rank Fusion** ranks both lists together and keeps the top 10 qualifying matches by default. Open the search icon, turn off **Filter search results**, and set **Fused results** to a positive number. This limit applies to both the chat and its search agent.

**Chat cutoffs.** Use **BM25F cutoff** and **Gemma cutoff** in the search menu to override the plugin thresholds
for this chat. Enter a decimal from 0 to 1. Clear either field to follow the plugin setting again.
The BM25F cutoff applies with fusion on. Separate agent limits can have their own cutoffs.

**BM25F relevance cutoff.** In **Note search (RAG)**, the default 0.70 keeps word matches scoring at least
70% of the best visible match in fused searches. Exact headings, phrase matches and qualifying Gemma hits stay.
Enter 0 to disable this filter. Changes take effect on the next search.

**Similarity thresholds (optional).** These thresholds apply only to the vector results. A strong word match can
still be selected by hybrid search. The plugin settings have two
thresholds: **automatic notes** and **model's own searches**. They start at the
recommended numbers, and a change counts from the next message, with no new index. Measured on 957 invented English notes:

| Model            | Automatic threshold | Wanted notes found | Off-topic messages that get notes anyway |
| ---------------- | ------------------- | -----------------: | ---------------------------------------: |
| EmbeddingGemma 2 | 0.69 (recommended)  |               90 % |                                     36 % |
| EmbeddingGemma 2 | 0.72                |               81 % |                                     19 % |
| EmbeddingGemma 2 | 0.74                |               71 % |                                      4 % |

In a larger graph more unrelated notes reach any threshold, so try a higher one when they show up under **Sources**. For the
model's own searches the recommended threshold is 0.62; above 0.66 good notes go missing.

Every hit is re-read from the live graph and re-filtered for the asking model before it is used, so
a stale vector never brings back hidden, banned or deleted text. One index serves everything:

- Orchestrator chats (Claude, Codex, Ollama and API models) send the message without automatic index matches.
  When you ask for a search or the answer needs more information from your graph, the default instructions
  tell the model to call both `search_knowledge` for meaning and `search_blocks` for words before continuing.
- `search_knowledge` needs Logseq open on the same graph with the index built. The plugin returns block
  references for the Orchestrator to read through the model's privacy rules. The same applies to connected apps
  such as Claude Desktop. Word search still works without an index.
- Browser-local chats and browser-local `@ai` replies can get automatic matches. Claude and Codex
  quick replies to `@ai` use only the question.

**Past chats.** The chats saved on **AI chats memory** are searched by meaning in two parts. Each has a switch under
**Plugin settings → Note search (RAG)**, and both are on:

- **Search past chats with the notes** puts the summary of each chat and your own messages into the vector database of
  your notes. They count as much as a note and share its places. A message that was found brings the beginning of its
  answer. Very short messages, such as “ok, continue”, are left out.
- **Search AI answers in past chats** puts the answers into a second vector database. They come after the notes, one
  block each. Under the Search icon, set **Notes → Past AI answers per search** from 0 to 10 (default 10).
  In Logseq, choose **Save answer limit as default** to use that number for Normal and Kraken in new chats.

A chat is indexed again by itself about 20 seconds after it is saved or updated. The other chats stay as they are.
The AI knows that such a result is one piece of a discussion, and can open the messages around it or the whole chat.
Word search finds past chats like any other note, every message included, whatever these switches say.

**Rare words.** In a search by words, a rare word of the query counts more than a common one, so “walnut” decides before
“table”. Only notes that the model may see are counted, so private notes change nothing in the order of the results.

A search of one project finds only the chats that belong to that project now, or to one of its sub-projects.

| Who searches                                             | Past chats it can find                                                                           |
| -------------------------------------------------------- | ------------------------------------------------------------------------------------------------ |
| A panel chat with an Orchestrator model, **All notes**   | All                                                                                              |
| The same chat with one project picked                    | Those of the project                                                                             |
| Claude Desktop, Codex or ChatGPT, connected to the graph | All                                                                                              |
| Claude Code or Codex, connected to a project             | What you pick under [Saved chats](#projects-and-connected-apps), by default those of the project |
| `@ai`, jobs and browser-local models                     | All, while their switch is on                                                                    |

Three switches stand under the two above, and all are on: **Allow @ai to access chat history**, **Allow jobs to access
chat history** and **Allow browser-local models to access chat history**. Off keeps the page **AI chats memory** from
them in every search, also by words, and when they ask for the page by name. Claude and Codex answer `@ai` from your
question alone, so its switch changes nothing for them. A browser-local chat that searches one project finds no past
chats by meaning. Kraken and `/plan` find and open the same past chats as the chat they work in.

### Search scope and sources

Open **Context → Note search scope** to filter this tab by source, project and inclusive dates.
Choose **All notes**, **Non-journal pages**, **Journals** or **Tasks**. Use **Created** or **Last edited**
for changes to the record and **Journal day** for the date of a journal. For example, to look for battery
tests revised in February, filter on **Last edited** from February 1 through the last day of the month.
Read the results to establish when the tests actually ran.

**Projects** lists available projects. A project chat searches all notes, like any other chat. Pick a project to
search only its notes. A job that belongs to a project always stays with the notes of that project. **Reset scope** clears the tab filters. These filters narrow matching records.
Explicit attachments, nearby context, direct reads and chat history can still supply other material.
Use **Privacy rules** to restrict access.

**Prefer notes from different pages**, under **Plugin settings → Search results**, is off by default. Turn it on to reduce repeated pages and similar
passages without rebuilding the index. Ranked matches are examples. For a complete list, ask the model to
continue through **Next offset** on tools that support it and to report any gaps.

Click a citation to check its source. Numbered references use notes attached to that reply. Tool results
can link to a block or page. A missing reference can remain plain text.

## Claude Desktop through MCP

This is an alternative chat surface, not another item in the Logseq AI model picker: you keep the
conversation in **Claude Desktop**, while the local Orchestrator supplies its Logseq tools through MCP.
Claude Desktop keeps its own account sign-in and conversation history; Logseq AI supplies the
privacy-filtered graph access, search by meaning, audit trail, and change approvals. It does not
automatically send the panel transcript, global prompt or memory pages. Check [saved project chat access](#projects-and-connected-apps) separately.

Before connecting it:

- [start the Orchestrator](#starting-the-orchestrator) and make sure the Logseq AI panel can connect to it;
- sign in to Claude Desktop normally; and
- build the [note-search index](#note-search) if you want Claude Desktop to search by meaning.

Open the graph in Logseq. In the plugin's settings, open **Connected apps** and press **Connect "Demo"** beside
**Claude Desktop and claude.ai**; the button has the name of your graph. Quit Claude Desktop and open it again. The line
of that graph then says that the app is open, and later when it was last used. **Codex** is connected the same way.

**One connection for each graph.** The app gets a server named after the graph, such as `logseq-Demo`. Name the graph in
your chat: "Find my trip notes in Demo." To use a second graph too, open it in the same window and connect it. Each
connection has its own line and its own **Disconnect**.

- A connection never reads or changes another graph. If Logseq switches in the middle of a request, the request is refused.
- The Orchestrator works with one Logseq window at a time, and a connection answers while that window shows its graph.
  Otherwise its line says **Paused**. So with two graphs in two windows, only the graph in the window that has the Orchestrator
  answers.
- The Orchestrator moves to a window when the panel opens there, also by itself at start or for an approval card, or when you
  open the Logseq AI app from it. If two windows start with an open panel, the last one gets it.
- **Orchestrator service**, on the settings page and in the panel's **Engine** window, shows **Graph of the Orchestrator**. Choose
  another graph there, and the Orchestrator moves to its window within seconds. The list has the graphs that are open in Logseq
  windows with this plugin. The app's own shortcut and tray icon
  belong to no window, so the app then keeps the window that has the Orchestrator.
- A refused request says why: another graph is open, the graph of the same name in another Logseq is open, Logseq took too
  long, or the privacy lists have not arrived yet. The line under **Connected apps** shows the same reason and the time
  until the app's next request. The app learns the name of the open graph only when it has a connection to that graph too;
  your settings always show it.
- The app allows only letters, digits, `-` and `_` in the name. Other characters become `-`, and a name with none of
  the allowed ones becomes `logseq-graph`. A second graph with the same name gets a number. Every tool also carries the
  full name of its graph, so the model can tell them apart.
- A connection named `logseq-ai` is from an older version, which had one for all graphs. It gives no notes any more.
  Connecting a graph replaces it.

The same from a terminal, in the installed plugin's folder (in a source checkout, the `plugin` folder after a build):
`bash scripts/orchestrator.sh connect claude-desktop` on macOS and Linux, and in PowerShell on Windows
`powershell -ExecutionPolicy Bypass -File scripts\orchestrator.ps1 connect claude-desktop`. It connects the graph of the window
that has the Orchestrator.

Connecting backs up an existing Claude Desktop configuration, adds only the graph's own MCP server
entry to `claude_desktop_config.json`, and creates a separate local token for it. It does not put that
token in Claude Desktop's config. An entry of the same name that starts another program is left alone, and the page says
so. If the row later offers **Repair**, a plugin update moved the Orchestrator: press it and open the app again. It repairs all graphs of that app.

| System  | Claude Desktop's configuration folder                                                      |
| ------- | ------------------------------------------------------------------------------------------ |
| macOS   | `~/Library/Application Support/Claude`                                                     |
| Windows | `%APPDATA%\Claude`, or the packaged app's own folders under `%LOCALAPPDATA%`; see the note |
| Linux   | `~/.config/Claude`, or the same folder in `$XDG_CONFIG_HOME`                               |

On Windows, which folder the app reads depends on how it was installed, so the entry goes into each
one that exists. The command prints the files it changed.

`orchestrator.sh` and `orchestrator.ps1` run any Orchestrator command on Logseq's built-in Node when they find it.

Ask Claude Desktop to search or work with your Logseq knowledge. Alongside the page, block, task,
tag and property tools, it can call `search_knowledge` to search by meaning. The Orchestrator answers that
call by asking the Logseq AI panel to search its index, so keep Logseq open on the same graph. It
must call the tool when relevant—found notes are not silently injected into every message.

Every Claude Desktop MCP call is treated as a **cloud** call. That means the same cloud privacy
rules, `#private` and `ai-access` controls, banned words, audit trail, and reviewed
write cards apply. Keep the Logseq AI panel available while Claude Desktop proposes a change: the
Orchestrator shows the approval card there and returns its result—or a “still waiting” status Claude can
check again after you decide. Logseq AI filters what it returns, but cannot control what Claude
Desktop does with that returned content or its other tools.

Claude Desktop reads what a cloud model in the panel reads, like Codex and ChatGPT on a whole graph. So it also gets
**AI Memory** and the saved chats of all projects, whatever **Saved chats** says in a project's connection settings. It can't save or delete a memory. To keep
one of these pages from it, mark the page `#private`; cloud models in the panel lose it too.

**Disconnect** ends that graph's access at once and removes only its entry from the file. In a terminal,
`disconnect claude-desktop` does this for all graphs.

**On claude.ai.** A chat on the site can use the same tools while Claude Desktop is open on this computer and signed
in to the same account. Claude Desktop keeps a connection to Anthropic, and the site's calls come back through it.
Anthropic's documentation asks for a paid plan and names no setting to turn on. The Orchestrator can't tell these calls
from the ones of the app, so the same rules apply: such a chat can read **AI Memory** and the saved chats too.

## ChatGPT through OpenAI's tunnel

ChatGPT's site runs on OpenAI's servers and can't reach the Orchestrator, which listens only on this computer. OpenAI's own
program, [tunnel-client](https://github.com/openai/tunnel-client), connects outwards and hands ChatGPT's calls to the
Orchestrator. No port is opened. This is experimental: OpenAI documents custom servers for Business, Enterprise and Edu, and
other plans may not offer them.

Everything is in the plugin's settings, under **Connected apps → ChatGPT site**:

1. Press **Create a tunnel**. In the [tunnel settings](https://platform.openai.com/settings/organization/tunnels),
   connect it to your ChatGPT workspace, copy its id (`tunnel_…`) and paste it in the card.
2. Press **Create a key**. Make an [API key](https://platform.openai.com/settings/organization/api-keys) with only
   **Tunnels: Read and Use** and paste it. The Orchestrator keeps it in your system's password store. With both values pasted
   the card connects by itself; typed ones need **Connect**. Wait for **Connected to OpenAI**. A wrong key or id is
   named there.
3. Press **Copy id and open ChatGPT**. There, press **+ → Add custom MCP server**, give it the name that the card says,
   choose **Tunnel** under Connection, paste the id, and choose **No authentication**. The Orchestrator asks for its own
   token, which our adapter adds on your computer.

The first connection downloads one fixed release of `tunnel-client` (about 30 MB) from
[OpenAI's GitHub releases](https://github.com/openai/tunnel-client/releases). It is used only if its size and SHA-256
match the ones in this repository. OpenAI does not notarize this file with Apple, so the SHA-256 is the check here. Only
the program is kept, in the Orchestrator's data folder under `tunnel-client`. The Orchestrator starts no other copy, such as one from
Homebrew. After a plugin update with a newer release, the next **Connect** gets it, and until then the old one keeps
working.

The first two steps stay yours. OpenAI lets a program create tunnels only with an admin key, which can manage your whole
organization, and that is too much to give away for one click less.

One tunnel serves one graph. To use another one, open it in Logseq and press **Use "…" instead** in the same row, then
refresh the server's tools in ChatGPT.

The Orchestrator runs the tunnel until you press **Disconnect**, and starts it again when the Orchestrator starts. ChatGPT counts as
a **cloud** app with the same privacy rules, reviews and cards as Claude Desktop, and it reads **AI Memory** and the
saved chats too. It may ask before each read too,
because the Orchestrator does not label its tools as read-only for connected apps. What it reads goes to OpenAI, as with any
ChatGPT message.

**Disconnect** ends the tunnel and ChatGPT's access at once and keeps the key; **Delete key** removes that too. Delete
the tunnel and the key on OpenAI's pages as well.

## Everything in the panel

- **Work in a real chat workspace.** Create multiple chats, put them in tabs or split panes, set
  model and reasoning choices per chat, attach text, Markdown or images, and use web search where
  the selected provider supports it.
- **Drop PDFs into an Orchestrator chat.** When you press Send, Claude Code, the Claude API and the OpenAI
  API receive the original PDF. Codex CLI can search attached PDFs, read page text and request page images on demand through the Orchestrator. Older Orchestrators receive page images and extracted text. Other Orchestrator providers receive
  extracted text, which requires a searchable PDF. Chat history keeps the version you sent.
- **Ask questions about your graph.** The assistant can search pages and blocks, follow links and
  backlinks, inspect tasks and properties, and use the current page or selected blocks as context.
- **Chat without the cloud.** Browser-local models run inside Logseq; switch a started chat to
  another model or engine and its text comes along (a cloud model asks before it sees a local part).
- **Dictate instead of typing.** Click the mic in the composer and speak; Parakeet Ultra or Cohere Transcribe 2
  Nano transcribes on your computer and the text lands in the draft. See [Voice models and the microphone](#voice-models-and-the-microphone).
- **Use local semantic search.** Optional note search retrieves relevant notes from a local
  per-graph index so you do not have to manually attach every page to a question.
- **Understand a slow turn.** Open a completed task's activity card to see a content-free timeline
  of retrieval, model, tool, and approval steps. It shows timing, first-token delay, reported
  token/cache counts, and local context-window use without copying prompts, notes, or replies.
- **Choose what a reply shows.** The gear beside **Context** on a reply's card turns its parts on and off:
  the model's thinking, all steps, the turn inspector, the token counts, and whether details start folded.
  The timeline above is the **Turn inspector**, which is off at first. Claude and Codex send a summary of their thinking.
  Thoughts, and the short notes Codex writes while it works, stand between the steps. When the answer is there, click
  **Activity** to read them. They are saved with the chat and are never sent to a model.
- **Review changes before they happen.** Creating pages, blocks, tasks, edits, moves, and deletes
  is presented as a clear review card. Nothing changes until you apply it, unless you explicitly
  opt into automatic approval. Saved chats and some memories are [an exception you can turn off](../README.md#privacy-data-and-control). In **Plugin settings → Changes made in chats**, choose
  whether to approve new content, edits or deletions automatically. All three start off
  and count for every chat. A change with a warning always shows a card, and automatic edits and deletes wait 2 seconds so
  you can stop them. Browser-local changes always require review.
- **Tag Orchestrator writing.** **Plugin settings → Tag on AI-written notes** turns the tag on or off and sets its name (`#ai` by default).
  Notes that already have a tag keep it.
- **Choose how the assistant works.** At the top of **Plugin settings**, **System prompt** has three choices.
  **Thinking companion** (the default) thinks along: it brings up notes you did not mention, objects and helps with ideas.
  **Thinking companion + task assistant** finishes the task first and then adds the thought that helps it most.
  **Task assistant** is about results, obstacles and the next step, and keeps its own ideas short. **Read this prompt** shows
  the whole text of the chosen one. A choice counts from the next message, for every Claude, Codex, Ollama and API
  model, and for Kraken, `@ai` and jobs. Models that run inside Logseq keep their own short prompt. To change a text,
  open **Global prompt** in the panel and unfold **System prompt**: each of the three keeps its own changes.
- **Set useful defaults.** Add a global prompt, keep an editable memory page, choose a default
  model, and tune keyboard shortcuts and appearance.
- **Reuse instructions as skills.** The plugin makes the page **AI skills** with seven skills to start from: a top-level block is a skill,
  with a line about it and the instructions under it. Click **+ → Skills** under the prompt and tick any number for your
  next message, or write a new one with **Add skill…**. If you delete the page, it is not made again by itself.
- **Add a block to context.** In Logseq on macOS press **Cmd + Shift + V**. The block being edited comes first,
  then the block under the pointer, then the selected blocks. This adds context without sending a message.
- **Tell the AI what to do with a project field.** Every field of a new project, such as **Meetings** or **Goals**, has the
  property **Agent instruction** with our text. Edit it to have that field handled differently. For a field of your own,
  click its line, press **Cmd + P** (macOS) or **Ctrl + Alt + P**, choose **Agent instruction** and write how its lines
  should look and what the AI should do, for example "Go through the sub-projects and put their tasks for today into
  today's journal". The AI does that when you ask about the field. It counts before the instructions of the
  whole project. Privacy and approvals still apply. To hide the lines on the page, click the property's name and choose **Hide by default**.
- **Keep a chat in a project.** Click **+ → Project…** and make one, or use a page you have. In each chat of the project
  the AI gets the goals, current state, decisions and open questions from its page. **Edit instructions…** in the same
  menu opens a window for rules that count in every chat of the project, such as the language of the answers. Save an
  empty text to remove them. The page **AI Projects** lists your projects. Add `#private` to a project's page to keep it from
  cloud models if your privacy rules hide that tag. See [Search scope and sources](#search-scope-and-sources).
- **Do more with a project.** From the same menu you can import meeting transcripts and documents (also a Notion export)
  or connect Claude Code or Codex to this one project.
- **Investigate one question.** Open **+ → Project… → Investigations…** and expand **Examples** for ideas. Choose
  **This project** or **The whole graph**. Leave **Keywords** blank to go through every note the model can read in that
  selection, or enter comma-separated words to narrow it down. **Count notes** shows the estimated size before you start.
  The model looks for evidence for and against possible answers. The answer and checked quotes appear under
  **Investigations** on the project page. You can stop and continue later with another model.
- **Forget a note.** Right-click a block and choose **Forget this (Logseq AI)**. It also lists chats and backups with the same
  words, and you choose which of them go too.
- **Ask from a note without opening chat.** Add `@ai` to a block or comment. Leave the block or pause
  for half a second when `@ai` starts the line, or a tenth of a second when it follows text. Editing
  the request again cancels an unfinished answer. Replies appear below the block or in the comment thread.
  Choose **Default @ai model** and **Default @ai effort** in Settings. **Codex Fast for @ai** requests
  priority processing on supported Codex models. It uses more quota and starts off. Codex and Claude quick replies
  receive only the question. They have no graph tools, previous conversation or web search. The Orchestrator
  keeps an empty Codex thread or a fresh Claude process ready for the selected provider. Switch @ai
  off to release it. For models with graph tools, the three approval switches control additional
  changes and start off. Tasks tagged `#job` have separate permissions and web search settings.
- **Use supported coding assistants with graph tools.** The Orchestrator can optionally expose the same
  privacy-filtered tools to Codex or Claude Desktop through a local MCP connection, including search
  by meaning while Logseq is open, and write review by default.

### Using skills

Choose **+ → Skills** and tick one or more skills for the next message. Search keeps the current
selection. Uncheck a skill or remove its chip to drop it. Skills use the tools the selected model already has.

| Bundled skill                 | Example request                                                            |
| ----------------------------- | -------------------------------------------------------------------------- |
| Meeting notes to tasks        | Turn the latest project meeting into tasks and link each one to the notes. |
| Analogical search             | Where else have we solved this kind of bottleneck?                         |
| Investigate this page         | What changed on the open project page?                                     |
| Evidence-backed investigation | Which observations support the redesign? Which contradict it?              |
| Competing mechanisms          | What could explain the fall in throughput?                                 |
| Experiment design             | How can I distinguish those explanations cheaply?                          |
| Argument map                  | Which notes support or oppose this claim?                                  |

## Projects and connected apps

In **+ → Project…**, select a project and choose **Connect Claude Code…** or **Connect Codex…**.
Use **Connect**, review the command and follow the instructions for your client. Claude Code uses
the repository folder you choose, in the terminal and in the VS Code extension: start a new chat there after you ran the command. A Codex project connection is available across folders. A separate
whole-graph connection stays active until you disconnect it.

- **Graph access** defaults to **Project**. **Full graph** broadens access to all notes the privacy
  rules permit. This setting applies to apps connected to that project.
- **Saved chats** says which chats from the panel these apps find in their searches and can read:
  **This project** (the default, with its sub-projects), **This project and chats without a project**, **All chats** or
  **None**. A project set to **None** keeps its chats from the apps of every other project too, also from those with
  **All chats**. A chat can quote notes that the app may not open itself, so **All chats** can show more than
  **Graph access** does. Chats of a project that is hidden from cloud models stay hidden, and so does **AI Memory**,
  also with **Full graph**. An app that is connected to the whole graph is not tied to a project, so this doesn't limit it.
- **Plugin settings → Connected apps** controls automatic additions, edits, deletions and imports separately
  from chat approvals. All four start off. Changes with warnings still need review.
- **Disconnect** revokes that project's connection for the selected app. Removing a project revokes its
  connections and leaves the pages in Logseq.

Use the Orchestrator's MCP connection for filtered access. Logseq Desktop's native MCP endpoint bypasses
these controls.

## Memory and saved chats

Orchestrator chats have two sets of controls in **Plugin settings**. Browser-local chats do not use Orchestrator memory.

**Personal memory** manages details on the **AI Memory** page. Set **When to ask before saving personal details**
to **Always ask** to review additions and changes. Automatic saves offer Undo. Deletions, background
suggestions and proposals to shorten the page require approval. To review one existing chat, send
`/review-memory`. This uses a model call and offers additions for review.

**Chats memory** manages summaries and transcripts on **AI chats memory**. A chat first becomes eligible
when you switch to another chat or after 30 minutes of inactivity. Later updates wait for inactivity.
The transcript uses message text and file names, excluding attachment bodies. Ask about a past conversation
by topic to search its saved description and summary, then read details if needed. [Note search](#note-search)
can also find saved chats by meaning.

- Cloud-only chats are saved by default. Local and mixed chats require **Save chats that use local models**.
  Enabling this can expose private material to cloud models and to apps with access to saved project chats.
- The default summarizer uses the chat's own model. A fixed model can receive conversations from other
  providers. Summaries and memory suggestions use model quota. A banned-word match can prevent saving
  or remove an earlier saved copy. The panel shows a warning.
- Turn both saving switches off to stop future automatic archiving. Existing copies remain.
  **Delete the saved copy with the chat** controls what happens when you delete an Orchestrator chat.
  The default asks on first deletion. Uninstalling the plugin leaves graph pages in place.

## Jobs and tasks

Open **Jobs → New job** and describe the work. Under **Custom rule**, say when it should run,
such as “When a task with #Client is marked Done.” Select **Generate rule**. The model named under
the button receives your description and any current rule. The Orchestrator checks the rule locally.

Review the summary. **Per block** tracks each edited block separately. **Per page** groups edits
on the same page. The matching block or page is included when the job runs. **Try it on** previews
matches on the open page without starting the job. Use **Refine the rule** and **Update rule** to
change it in words, or **View or edit code** to change the expression or its scope directly.

Choose the model, permissions and where to save the answer. Keep Logseq open to report edits.
The first observed match can start a job, even if the block already matched before you edited it.
To trigger again, that block or page must stop matching and then match again. If a reported edit
undoes a match before the run starts, the Orchestrator drops that run.

For time-based jobs choose **Once** or **On a schedule**. Older fixed rules and their delays
continue to work. Use **Replace with a custom rule** to change one, including any delay in your
description. The replacement takes effect when you save.

For a task in Logseq, tag it `#job` and set its status to **Doing**. Check the task settings in **Jobs**
for its model, daily run limit, result placement, web search and allowed changes. These settings apply
to the graph's tagged tasks. Review run history before retrying a failed job to avoid duplicate changes.

## Long chats and limits

### Continue mode

In a Claude or Codex Orchestrator chat, open **+ → Continue** and check **Enable continue mode**.
It applies to new messages in this open chat. The request then runs until a separate check finds every
requested result, it needs you, it fails, or you press **Stop**. There is no fixed number of answers or retries,
so a request that never gets finished keeps using tokens until you stop it.

**The check.** After each answer to an ordinary text request, a call without tools compares the answer with the
request. It keeps a checklist of the requested results, and an open item outranks a claim that all is done.
It also gets counts that the Orchestrator recorded: which tools succeeded or failed, and how many changes were applied,
failed or declined. It cannot open your graph itself. The open items go into the next attempt.
**/plan** and **/goal** keep their own behavior.

**Who checks progress.** With **Current model**, the model that wrote an answer also checks it. With **Different
model**, the other CLI provider checks: Codex in a Claude chat, Claude in a Codex chat. Choose its model and effort.
It only checks and never does the work.

- If it reaches a usage limit, the current model checks instead. After the limit resets, the chosen model checks again.
  If both are limited, the Orchestrator waits for the earlier reset. If the check fails for another reason, the current model
  checks that answer.
- It gets the request with its text files, the answers to this request, the checklist and the counts. It gets no earlier
  messages, but an answer can quote them or your notes. Your banned words are checked first. If you deny any part, or
  another graph is open by then, it gets nothing and the current model checks.
- This choice is separate from **Use second provider**. The chat says which model checks each answer.

**What it waits for**

| What happens                                    | What Continue does                                                                                                                                                           |
| ----------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Usage limit                                     | Waits for the reset, or hands over to the second provider. Without a reset time it tries again after one minute, then doubles the delay up to 30 minutes.                    |
| Usage limit during the check                    | The answer is saved. The current model takes over from a chosen checker. Without one, only the check runs again after the reset.                                             |
| Provider down or overloaded                     | Tries the same provider again after 15 seconds, doubling the delay up to 30 minutes. It never hands over for this. From the third time in a row the chat asks for attention. |
| No progress                                     | Shows a warning and keeps trying with growing delays. Every second time in a row it uses a new session, without the failed attempts in its context.                          |
| Missing input, a declined change, another error | Ends the run and asks for attention.                                                                                                                                         |

**The second provider**

- **Use second provider** lets the other CLI take over on a usage limit. Choose its model and effort.
  The current request goes with it, including attachments, chosen notes, project, skills and chat instructions.
  The normal privacy checks and approvals still apply. The primary model stays selected for the next message.
  If both are limited, the Orchestrator waits for the earlier reset.
- **Pass current chat context** is off by default. Turning it on shares recent conversation text and the progress
  of this request between the two. Messages to models on this computer stay out unless you shared them with the second
  provider itself. Messages you chose not to share with it stay out too. The chat says how many were left out.
  Attachments of earlier messages also stay behind. Text that a provider wrote goes through your banned words first.
  The second provider uses a separate session. The chat’s other sharing settings don’t change.

**Restarts.** The Orchestrator must run for the work to go on. A wait is saved with the chat, so it continues after a
restart, if the same graph is open. If the wait was for the check, the model first gives a new answer. A run that was
cut off while a model was working does not start again by itself, because a change may be half done: the chat asks for
attention.

**The activity list.** Open the circular arrows beside **Jobs** to see the chats since the Orchestrator started. The gray
number counts running chats, amber those needing attention and green completed ones. Click an entry to open its chat.
Pale orange arrows indicate a limit wait. The summaries come from the check. How other tools do this, and why Continue
differs, is in [the research note](CONTINUE-RESEARCH.md).

### Context and timeouts

Open **Plugin settings → Limits and timeouts** at the bottom of the page. Changes apply to new work.

- In **Context → Conversation**, choose **Auto-compact at** to set a token threshold or **Auto** to
  use the model’s default. After Claude or Codex has answered, **Compact now** summarizes older messages
  in its saved session. Wait for the chat to finish any queued replies first. Manual Codex compaction
  requires the App Server and a local Codex login. The transcript stays in the chat.
- The orchestrator estimates space for new input using model
  metadata when available. On the first turn it may have to estimate the window too. Selected notes get
  up to 25% of the remaining estimate, memory up to 5%, and individual graph reads up to 5% of the window.
  These are editable defaults. A new session or provider handoff can still exceed the receiving model’s context.
- The paid API timeout warns after 60 minutes by default and leaves the same reply running.
  **Stop paid replies at the timeout** enables a deadline. Paid turns allow 20 model rounds by default.
  At each checkpoint, **Continue** keeps the same turn and its tool results. **Stop** ends the reply.
  Select 0 for unlimited rounds. A round can request several tools.
- Timed-out orchestrator and graph reads and temporary API failures before streaming get two retries by default.
  In interactive orchestrator chats, **Retry** gives a temporary paid API failure or timed-out graph read
  one more attempt. Paid retries may incur extra charges. Choose **Stop** for the API or **Skip** for a read.
  Check the chat before repeating a failed send or edit. The original request may have succeeded.
- The queue, manually selected notes and imported history have no default count cap.
  Chat requests and imports have no app size cap. Model discovery has a separate
  100 MB budget per CLI listing or API page.
- Resource warnings track orchestrator RAM and chat files separately during active turns. The default is
  10 GB each. Warnings do not delete files or guarantee that the operating system can supply that memory.

For default values and the code that enforces them, see [Project limits](PROJECT-LIMITS.md).
For a truncated result, check the chat and [warning diagnostics](#warning-diagnostics).

## The Logseq AI app

Optional. **Plugin settings → Logseq AI app → Install** has the Orchestrator download Electron's official release (about
120 MB, checked against a pinned fingerprint) and build a small **Logseq AI** app on your computer, with no
administrator rights. The app shows this chat in its own window: above every other app, on every desktop and over
full-screen apps (macOS and Linux), shown and hidden with a shortcut from anywhere (default ⌘⇧Space, or
Ctrl+Shift+Space). A second shortcut (default Alt+Shift+Space) opens it with the mic on; press it again to stop the mic.
Both can be changed under **Keyboard shortcuts**. **Enable combination** there makes the first shortcut do a whole voice
message. Each press opens the app, starts recording, stops recording or sends the message, in that order.
While waiting for a reply, press again to hide the app if the shortcut opened it. After the reply, or if the app was
already open, the next press starts recording again. The app lives in the menu bar or tray, uses Orchestrator models, and keeps working while Logseq is closed
as long as the Orchestrator runs. Search by meaning still needs the plugin open on the same graph.
The helper has a scoped token. Manage providers, keys and installation from Logseq. Voice input
there needs the voice model once more (from the app's **Self-check** page). **Remove** in the same card deletes it.
Windows and Linux builds are not yet tested on real machines.

## Voice models and the microphone

Click the mic in the composer, speak, and click it again. A voice model transcribes the recording on
your computer with WebGPU and puts the text in the draft; nothing is sent until you press Send. Install a
model once in **Plugin settings → Voice input**, then pick it under **Model the mic uses**. Both models detect the language of each recording themselves;
there is no language selector.

| Voice model                                                                          | Languages                                                                                                                                               | Download | Memory while loaded |
| ------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------- | -------- | ------------------- |
| **Parakeet Ultra** (default; Moondream, from NVIDIA Parakeet TDT 0.6B v3; CC BY 4.0) | 25 European languages, Ukrainian, Russian and English among them                                                                                        | 0.5 GB   | about 0.9 GB        |
| **Cohere Transcribe 2 Nano** (Cohere; Apache 2.0)                                    | 14: English, German, French, Spanish, Italian, Portuguese, Dutch, Polish, Greek, Arabic, Chinese, Japanese, Korean, Vietnamese. No Ukrainian or Russian | 0.37 GB  | about 0.6 GB        |

Memory was measured on a MacBook Air M2 with the model loaded (Logseq's GPU process plus the plugin's
worker). Parakeet Ultra is also faster: a 5-second clip takes about 0.9 s against 1.2–1.7 s for Nano.

**Free the voice model's memory** sets how long the model stays loaded after you dictate: right after each
dictation, after 1, 5 or 15 minutes (5 minutes is the default), or **Keep it loaded**. Freeing it gives the
memory back: the voice model has a worker of its own, which is ended, while the note-search models stay loaded. The drawback is the next dictation: it has to
load the model again, about 3–4 seconds (up to 20 the first time after a restart). Loading starts the moment you press the mic, so most of it happens while you speak;
a short dictation waits for the rest. **Keep it loaded** holds the memory until Logseq closes.

### macOS: open Logseq with Logseq + Mic

Logseq for macOS (checked with 2.0.4) is signed without macOS's microphone entitlement. Opened from the
Dock, Finder or Spotlight, Logseq is never asked for the microphone and records only silence; it does not
even appear under **System Settings → Privacy & Security → Microphone**. The panel notices this within a
second of pressing the mic and offers the fix.

The fix is **Logseq + Mic**, a small app beside Logseq that opens Logseq with its own microphone
permission. It is built on your Mac with tools that ship with macOS, changes nothing in Logseq, keeps
working after Logseq updates, and needs no developer account. Setting it up also puts it in the Dock in
Logseq's place (with Logseq's icon), so the Dock icon you already use opens Logseq with the microphone.

1. Set it up:
   - **With the Orchestrator running:** click **Set up Logseq + Mic** in the panel's microphone dialog.
   - **Without the Orchestrator:** click **Copy command** in that dialog and run it in Terminal, or, from a
     checkout of this repository:

     ```bash
     bash orchestrator/scripts/make-logseq-launcher-macos.sh
     ```

     If Logseq is not in `/Applications`, add the path to `Logseq.app`; add `--no-dock` to leave the Dock
     as it is.

2. Quit Logseq (⌘Q) and open it again from the Dock.
3. The first time you dictate, macOS asks whether "Logseq + Mic" may use the microphone. Click **Allow**.

If Logseq starts at login, swap it for Logseq + Mic in **System Settings → General → Login Items**.

How it works: macOS holds the app that started a process responsible for its microphone use. Logseq + Mic
starts Logseq itself, so Logseq records under its permission (which is also why Logseq started from
Terminal can record), and then quits. While Logseq runs, its own icon also shows in the Dock's running
section. Clicking Logseq + Mic again brings Logseq to the front; if Logseq was opened another way (Finder,
Spotlight), it asks you to quit Logseq first.

To undo it: the setup saved the Dock as it was in `~/Library/Application Support/Logseq + Mic/` and printed
the command that puts it back. Then delete `~/Applications/Logseq + Mic.app` and its entry under **Privacy &
Security → Microphone**. Building it again makes macOS ask once more. For a one-off session without it,
start Logseq from Terminal: `nohup /Applications/Logseq.app/Contents/MacOS/Logseq >/dev/null 2>&1 &`

### Windows and Linux

No launcher is needed. On Windows, turn on **Settings → Privacy & security → Microphone → Microphone
access** and **Let desktop apps access your microphone**. On Linux, Logseq records through PulseAudio or
PipeWire like any other app.

## Local models on Linux

Browser-local models, note search and voice input need WebGPU, which works through Vulkan on Linux and is not
on for every graphics card there. Run **Logseq AI: Check GPU readiness** first. If it finds no adapter, install your
card's Vulkan driver, then try starting Logseq with Chromium's switches for it:

```bash
Logseq --enable-unsafe-webgpu --enable-features=Vulkan
```

Use the name or path your Logseq starts with. We have not tested this on a real Linux computer. Orchestrator models
don't need WebGPU.

## Warning diagnostics

For Orchestrator failures, open **Plugin settings → Orchestrator service → Open Error logs**. Match the local
time of the failure to UTC in `Errors.md`. The **How to report** link on an error lets you add steps,
review the log excerpt and copy a report. Remove sensitive details before sharing it. Report suspected
data leaks [privately](../SECURITY.md).

For panel warnings, look for `warnings.jsonl` in Logseq’s plugin storage folder.
It is `~/.logseq/storages/logseq-agent-harness/`: on macOS, open Finder, press **Shift + Command + G** and
enter that path; on Windows, enter `%USERPROFILE%\.logseq\storages\logseq-agent-harness` in File Explorer's
address bar; on Linux, open it in your file manager. Review the file and share only relevant, redacted lines.

The file contains one JSON record per warning, including UTC time, warning source,
available versions, public model identifiers, turn IDs, configured limits and relevant
measurements. Known messages are preserved. Unrecognized errors are summarized to avoid
copying chat content, paths or credentials. The most recent 1 MiB is retained across graphs.
Delete the file to clear the history. The next warning creates it again.
