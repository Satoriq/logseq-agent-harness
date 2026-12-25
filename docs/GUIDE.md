# User guide

The details behind the [README](../README.md): every option, limit and platform note.

- [Starting the Bridge](#starting-the-bridge)
- [Models](#models)
- [Helpers and tools](#helpers-and-tools): MCP servers, Kraken, subagents
- [Note search](#note-search)
- [Claude Desktop through MCP](#claude-desktop-through-mcp)
- [Everything in the panel](#everything-in-the-panel)
- [Long chats and limits](#long-chats-and-limits)
- [The Logseq AI app](#the-logseq-ai-app)
- [Voice models and the microphone](#voice-models-and-the-microphone)
- [Local models on Linux](#local-models-on-linux)
- [Warning diagnostics](#warning-diagnostics)

For what reaches a model and what doesn't, see [Privacy, data, and control](../README.md#privacy-data-and-control).

## Starting the Bridge

Open **Plugin settings → Bridge service** or **Engine**. Choose **Start** for one session.
Use **Connect** if a Bridge is already running. Browser-local models work with the Bridge off.

1. Logseq opens a launcher from the installed plugin folder. It tries to run the bundled Bridge in the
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

The panel writes a one-time pairing request beside the bundled Bridge and connects over loopback.
Logseq windows share the same process. A session ends after three minutes without an authenticated
client or active work. Open stdio connections, ongoing requests, model turns and scheduled jobs keep it alive.
**Stop** ends the session immediately.

Choose **Install** only if you want the Bridge now and at every login, including when Logseq is closed.
**Uninstall** removes login startup and keeps your chats, settings and downloaded runtime. No administrator
password is needed. After a plugin update the panel restarts an idle session or login service when it can
verify its origin and activity. For older versions without these checks, use **Restart** or **Reinstall**.

If setup fails, review `setup.log` in `~/Library/Application Support/logseq-ai/logs` on macOS,
`~/.local/share/logseq-ai/logs` on Linux or `%LOCALAPPDATA%\LogseqAI` on Windows. Please
[report issues](https://github.com/Satoriq/logseq-llm/issues) with your system version and the error.
Remove private paths and tokens before sharing logs.

### What the Bridge does

Logseq plugins cannot launch programs or hold secrets safely. The Bridge is the local boundary that:

- runs Claude Code, Codex and Ollama, and calls configured API providers with keys from the system's
  password store (Keychain, the Linux keyring, or files encrypted by Windows). Without one on Linux or
  Windows, a key is kept in a plain file that only your account can open, and the settings say so;
- reads and changes your graph through the Logseq CLI for those models;
- applies the same privacy rules and banned words before content reaches a model, and shows
  write-approval cards in the panel; and
- serves the Logseq tools to Claude Desktop and Codex over MCP.

It listens only on `127.0.0.1` and the panel authenticates with a per-plugin token. Your privacy
lists are edited in the plugin settings and sent to the Bridge for the open graph before each Bridge
chat, so both engines enforce the same rules.

## Models

You need only one of these options. For Logseq AI panel chats, open **Plugin settings → Models** to
choose a default, or pick a model per chat from the composer.

| Option                     | What you do                                                                                                                                                                                                                                                                                                  | How Logseq AI authenticates                                                                                                                                                                                                                                                                                              |
| -------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| **Browser-local**          | In **Plugin settings → Chat models on this computer**, tick a chat model (Qwen3.5 0.8B/2B, Qwen3 0.6B, Qwen2.5 Coder 0.5B or LFM2 1.2B). It downloads once; every file is checked against a pinned size and SHA-256. Needs WebGPU: run **Logseq AI: Check GPU readiness** from the Command Palette to check. | Nothing to sign in to. The model runs in a worker inside Logseq, so your notes stay on this computer and the Bridge is not involved. These are small models with a short context: they can read notes and propose changes (LFM2 is chat-only), but have no web search or memory, and only Qwen3.5 reads attached images. |
| **Codex**                  | Install the [Codex CLI](https://help.openai.com/en/articles/11369540-using-codex-with-your-chatgpt-plan), run `codex`, and complete the ChatGPT sign-in when prompted.                                                                                                                                       | The Bridge runs your local Codex CLI with its existing ChatGPT/Codex login. It does not ask for an OpenAI API key for this option.                                                                                                                                                                                       |
| **Claude**                 | In Engine, choose Claude Desktop or the [standalone Claude Code CLI](https://code.claude.com/docs/en/overview). For the standalone CLI, run `claude auth login` if needed.                                                                                                                                   | On macOS, Linux and Windows, the Bridge looks for Claude Desktop’s local Claude Code runtime. Engine shows the selected executable, version and CLI sign-in status. Sign-in to the desktop app alone does not guarantee CLI access.                                                                                      |
| **Claude Desktop via MCP** | Keep your chat in Claude Desktop and follow the MCP connection steps in [Claude Desktop through MCP](#claude-desktop-through-mcp).                                                                                                                                                                           | Claude Desktop keeps its own account session; the Bridge adds privacy-filtered Logseq tools. This is not a model in the panel picker.                                                                                                                                                                                    |
| **Ollama**                 | Install/run Ollama and download a tool-capable local model (needs the Bridge).                                                                                                                                                                                                                               | Everything stays on your computer; Ollama is reached only over its local address. When it is running, compatible chat models appear in the model picker.                                                                                                                                                                 |
| **API provider**           | Add your own API key for Anthropic, OpenAI, Google Gemini, xAI, DeepSeek, Mistral, or OpenRouter in **Plugin settings → API keys** (needs the Bridge).                                                                                                                                                       | The key is sent once to the Bridge, which stores it in the system's password store; it is never a plugin setting. API providers appear only after their key is set.                                                                                                                                                      |

The **Model** menu checks for updates when opened and every 30 seconds while open. The Bridge
caches successful CLI and API listings for five minutes. It uses the installed CLIs, local Ollama
and each configured API provider's model endpoint. Catalog requests contain no notes or chat text. When you save an
API key, the Bridge asks that provider once whether it knows the key, and does not save one that is refused.
New choices keep your current selection intact and use **Auto** effort when supported levels are
unknown. Some providers list IDs without tool capabilities, so availability can still vary by account.
Browser-local models still require an installed, verified package.

If Claude or Codex is missing from the model list, first make sure its CLI works and is signed in
from a normal terminal. Then open **Engine** in the panel (it shows which Codex install the Bridge
uses) or run the Bridge's `doctor` command to check the CLI path or Logseq integration.

To list detected Claude and Codex installations, run `node bridge/scripts/find-model-programs.ts`
from the repository root with Node 24 or newer. It prints local paths and the current selections
without launching the CLIs. Engine uses the same discovery logic. It checks desktop runtimes,
editor extensions, PATH and common package-manager directories on macOS, Windows and Linux.
A background service may have a different PATH from your terminal. For a custom installation,
set `claudeBin` or `codexBin` to the absolute executable path in the Bridge’s `config.json`.

## Helpers and tools

**Tools of other services (MCP).** Click **+ → MCP servers → Add server…** under the prompt and give the server's address.
If it needs you to sign in, your browser opens its page; you can also paste a token. A ticked server is connected for all
Claude, Codex, Ollama and API chats. Each call shows a card with the exact text, and nothing is sent until you press
**Send**. **Allow for this chat** sends that call and lets the chat use every tool of that server without asking, until the
Bridge restarts. Each call still shows as a card. A call with a word from your banned list always asks. A local model can read
private notes, so it needs its own **Allow for this chat**. No other automatic approval covers these cards. Some services, such as GitHub, need a token or your own registered app
for the sign-in. Servers that you start as a program are not supported.

**Kraken mode.** Press the octopus button under the prompt before a question that needs connections. A separate
read-only agent on the same model follows backlinks and links several levels through your notes, then your chat
answers from its report. With Claude or Codex it also searches the web while the globe is on. It works for one message,
in Bridge chats, and uses many more tokens. **Right-click the octopus** for its settings: web search on or off, the
levels up and down (0 to 10, or Infinite to follow links until no unread page is left) and the longest report. They are
also in Settings under **Kraken mode**. It never follows a circle of links forever.

**Subagents in panel chats.** Ask Claude or Codex to “use two subagents to compare my
project notes and report conflicting deadlines.” They can also delegate independent parts
of complex research automatically. Expand the activity steps to see delegation. The main
assistant combines the findings into one reply. Extra calls count toward your plan usage.

Claude Code uses a custom Logseq assistant in restricted mode. Codex uses native subagents.
Both can use the current turn’s web tools when web search is on. Logseq reads and changes
go through the same Bridge privacy filters and approval rules, including auto-approvals.
Background jobs run without subagents. Allowing advanced raw graph access for cloud
models disables delegation for both CLIs. A turn that starts with delegation enabled
cannot use raw graph tools, even if settings change. Previously shared information may
remain in provider history. Start a new chat to keep earlier disclosures out of context.

## Note search

Open **Plugin settings → Chat models on this computer** and use the note-search card's
**Download & build the index** button (or run **Logseq AI: Download embedding model and build RAG**
from the Command Palette). It downloads EmbeddingGemma 2 (316 MB) once, checks every file
against its pinned fingerprint, and builds an index for the open graph inside Logseq. Nothing is
downloaded or indexed without that click, and it needs WebGPU but neither Ollama nor the Bridge.

The index stores float16 vectors, hashes and block UUIDs in the plugin's storage for that graph—not a
plain-text copy of your notes. A build saves checkpoints and resumes if interrupted; afterwards,
edited pages are re-indexed when you stop typing. Search combines meaning (vectors) with exact
matches from the database. The model loads when you start typing a question, so the first answer doesn't
wait for it.

**Indexes built before plugin 0.1.185** still work, but find the right note less often: their vectors were made
without the end token Qwen3 needs. Press the build button once. It makes every vector again, about 5–7 notes a
second on a MacBook Air M2, so a large graph takes hours. You can keep searching, close Logseq and go on later.

**Pictures.** One model, EmbeddingGemma 2, finds notes and pictures. It holds about 0.7 GB of memory while loaded (measured on a
MacBook Air M2).

EmbeddingGemma 2 (Google, Apache 2.0; ONNX export by onnx-community) downloads 316 MB when you press the build
button. It reads PNG, JPEG, WebP and GIF files saved in the graph, once each, on this computer: about 1–2 seconds
per picture. A question gets up to two
matching pictures as references to their blocks; the model is told that they are pictures, not what they show. A picture
follows the privacy rules of its block. Banned words are checked in the text around a picture, never inside it.

**Score limits (optional).** Search scores each note from 0 to 1 by how well it fits. The plugin settings have two limits:
one for notes added to your message automatically, one for searches that the model makes itself. They start at the
recommended numbers, and a change counts from the next message, with no new index. Measured on 957 invented English notes:

| Model            | Automatic limit    | Wanted notes found | Off-topic messages that get notes anyway |
| ---------------- | ------------------ | -----------------: | ---------------------------------------: |
| EmbeddingGemma 2 | 0.69 (recommended) |               90 % |                                     36 % |
| EmbeddingGemma 2 | 0.72               |               81 % |                                     19 % |
| EmbeddingGemma 2 | 0.74               |               71 % |                                      4 % |

In a larger graph more unrelated notes reach any limit, so try a higher one when they show up under **Sources**. For the
model's own searches the recommended limit is 0.62; above 0.66 good notes go missing.

Every hit is re-read from the live graph and re-filtered for the asking model before it is used, so
a stale vector never brings back hidden, banned or deleted text. One index serves everything:

- browser-local chats get matching notes as context;
- Bridge chats (Claude, Codex, Ollama, API) and `@ai` answered by a Bridge model receive block
  references found by the index, and the Bridge renders them through its own privacy view; and
- when Claude, Codex or Claude Desktop call `search_knowledge`, the Bridge asks the open Logseq AI
  panel to search, so that tool needs Logseq open on the same graph.

## Claude Desktop through MCP

This is an alternative chat surface, not another item in the Logseq AI model picker: you keep the
conversation in **Claude Desktop**, while the local Bridge supplies its Logseq tools through MCP.
Claude Desktop keeps its own account sign-in and conversation history; Logseq AI supplies the
privacy-filtered graph access, search by meaning, audit trail, and change approvals. It does not
share a Logseq AI panel chat's messages, global prompt, or memory page with Claude Desktop.

Before connecting it:

- [start the Bridge](#starting-the-bridge) and make sure the Logseq AI panel can connect to it;
- sign in to Claude Desktop normally; and
- build the [note-search index](#note-search) if you want Claude Desktop to search by meaning.

Run this from the installed plugin's folder (in a source checkout, the `plugin` folder after a build).
On macOS and Linux:

```bash
bash scripts/bridge.sh connect claude-desktop
```

On Windows, in PowerShell:

```powershell
powershell -ExecutionPolicy Bypass -File scripts\bridge.ps1 connect claude-desktop
```

The command backs up an existing Claude Desktop configuration, adds only its `logseq-ai` MCP server
entry to `claude_desktop_config.json`, and creates a separate local token for Claude Desktop. It does
not put that token in Claude Desktop's config. Quit and reopen Claude Desktop when the command finishes.

| System  | Claude Desktop's configuration folder                                                      |
| ------- | ------------------------------------------------------------------------------------------ |
| macOS   | `~/Library/Application Support/Claude`                                                     |
| Windows | `%APPDATA%\Claude`, or the packaged app's own folders under `%LOCALAPPDATA%`; see the note |
| Linux   | `~/.config/Claude`, or the same folder in `$XDG_CONFIG_HOME`                               |

On Windows, which folder the app reads depends on how it was installed, so the entry goes into each
one that exists. The command prints the files it changed.

`bridge.sh` and `bridge.ps1` run any Bridge command on Logseq's built-in Node when they find it.

Ask Claude Desktop to search or work with your Logseq knowledge. Alongside the page, block, task,
tag and property tools, it can call `search_knowledge` to search by meaning. The Bridge answers that
call by asking the Logseq AI panel to search its index, so keep Logseq open on the same graph. It
must call the tool when relevant—found notes are not silently injected into every message.

Every Claude Desktop MCP call is treated as a **cloud** call. That means the same cloud privacy
rules, `#private` and `ai-access` controls, banned words, audit trail, and reviewed
write cards apply. Keep the Logseq AI panel available while Claude Desktop proposes a change: the
Bridge shows the approval card there and returns its result—or a “still waiting” status Claude can
check again after you decide. Logseq AI filters what it returns, but cannot control what Claude
Desktop does with that returned content or its other tools.

To revoke access and remove only the Logseq AI MCP entry, run:

```bash
bash scripts/bridge.sh disconnect claude-desktop
```

On Windows, use `bridge.ps1` as above with `disconnect claude-desktop`.

## Everything in the panel

- **Work in a real chat workspace.** Create multiple chats, put them in tabs or split panes, set
  model and reasoning choices per chat, attach text, Markdown or images, and use web search where
  the selected provider supports it.
- **Drop PDFs into a Bridge chat.** When you press Send, Claude Code, the Claude API and the OpenAI
  API receive the original PDF. Codex CLI can search attached PDFs, read page text and request page images on demand through the Bridge. Older Bridges receive page images and extracted text. Other Bridge providers receive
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
- **Review changes before they happen.** Creating pages, blocks, tasks, edits, moves, and deletes
  is presented as a clear review card. Nothing changes until you apply it, unless you explicitly
  opt into automatic approval. Saved chats and some memories are [an exception you can turn off](../README.md#privacy-data-and-control). In **Plugin settings → Changes made in chats**, choose
  whether to approve new content, edits or deletions automatically. All three start off.
  **Chat settings** overrides those defaults for one chat. Browser-local changes still require review.
- **Tag AI writing.** **Plugin settings → Tag on AI-written notes** turns the tag on or off and sets its name (`#ai` by default).
  Notes that already have a tag keep it.
- **Set useful defaults.** Add a global prompt, keep an editable memory page, choose a default
  model, tune keyboard shortcuts and appearance, and set per-chat change-review behavior.
- **Reuse instructions as skills.** The plugin makes the page **AI skills** with seven skills to start from: a top-level block is a skill,
  with a line about it and the instructions under it. Click **+ → Skills** under the prompt and tick any number for your
  next message, or write a new one with **Add skill…**. If you delete the page, it is not made again by itself.
- **Keep a chat in a project.** Click **+ → Project…** and make one, or use a page you have. In each chat of the project
  the AI gets the goals, current state, decisions and open questions from its page, and follows what you wrote under
  **Instructions for the AI**. The page **AI Projects** lists them. Add `#private` to a project's page to keep it from
  cloud models. In such a chat, search looks only at the project's notes, unless you choose **All notes** under Context.
- **Do more with a project.** From the same menu you can import meeting transcripts and documents (also a Notion export),
  connect Claude Code or Codex to this one project, look for newer notes that may change a decision, and start an investigation: one
  question over hundreds of notes, which you can stop and continue later with another model.
- **Forget a note.** Right-click a block and choose **Forget this (Logseq AI)**. It also lists chats and backups with the same
  words, and you choose which of them go too.
- **Ask from a note without opening chat.** Add `@ai` to a request in a block or comment. After
  you leave the block, the model chosen in **Default @ai model** answers directly below it (or in
  the same comment thread) without opening the pane. A Bridge model can also change notes: each
  change waits on a card in the panel's Inbox. Browser-local models only answer.
- **Use supported coding assistants with graph tools.** The Bridge can optionally expose the same
  privacy-filtered tools to Codex or Claude Desktop through a local MCP connection, including search
  by meaning while Logseq is open, and all writes still wait for approval in Logseq AI.

## Long chats and limits

Open **Plugin settings → Limits and timeouts** at the bottom of the page. Changes apply to new work.

- Claude Code and Codex manage session compaction. The bridge estimates space for new input using model
  metadata when available. On the first turn it may have to estimate the window too. Selected notes get
  up to 25% of the remaining estimate, memory up to 5%, and individual graph reads up to 5% of the window.
  These are editable defaults. A new session or provider handoff can still exceed the receiving model’s context.
- The paid API timeout warns after 60 minutes by default and leaves the same reply running.
  **Stop paid replies at the timeout** enables a deadline. Paid turns allow 20 model rounds by default.
  At each checkpoint, **Continue** keeps the same turn and its tool results. **Stop** ends the reply.
  Select 0 for unlimited rounds. A round can request several tools.
- Timed-out bridge and graph reads and temporary API failures before streaming get two retries by default.
  In interactive bridge chats, **Retry** gives a temporary paid API failure or timed-out graph read
  one more attempt. Paid retries may incur extra charges. Choose **Stop** for the API or **Skip** for a read.
  Check the chat before repeating a failed send or edit. The original request may have succeeded.
- The queue, manually selected notes and imported history have no default count cap.
  Chat requests and imports have no app size cap. Model discovery has a separate
  100 MB budget per CLI listing or API page.
- Resource warnings track bridge RAM and chat files separately during active turns. The default is
  10 GB each. Warnings do not delete files or guarantee that the operating system can supply that memory.

When a result or context is cut short, check the Logseq notification and the chat for details.
For a bug report, review the relevant entries in `~/.logseq/storages/logseq-ai-panel/warnings.jsonl`
before sharing them. The plugin records diagnostics locally.

See the [searchable inventory](PROJECT-LIMITS.html) or [source list](PROJECT-LIMITS.md)
for remaining platform, provider, tool, and interface limits.

## The Logseq AI app

Optional. **Plugin settings → Logseq AI app → Install** has the Bridge download Electron's official release (about
120 MB, checked against a pinned fingerprint) and build a small **Logseq AI** app on your computer, with no
administrator rights. The app shows this chat in its own window: above every other app, on every desktop and over
full-screen apps (macOS and Linux), shown and hidden with a shortcut from anywhere (default ⌘⇧Space, or
Ctrl+Shift+Space). A second shortcut (default Alt+Shift+Space) opens it with the mic on; press it again to stop the mic.
Both can be changed under **Keyboard shortcuts**. The app lives in the menu bar or tray, uses Bridge models, and keeps working while Logseq is closed
as long as the Bridge runs. Its token reaches only its chats; settings, keys and installs stay in Logseq. Voice input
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
   - **With the Bridge running:** click **Set up Logseq + Mic** in the panel's microphone dialog.
   - **Without the Bridge:** click **Copy command** in that dialog and run it in Terminal, or, from a
     checkout of this repository:

     ```bash
     bash bridge/scripts/make-logseq-launcher-macos.sh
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

Use the name or path your Logseq starts with. We have not tested this on a real Linux computer. Bridge models
don't need WebGPU.

## Warning diagnostics

Reproduce the warning, then look for `warnings.jsonl` in Logseq’s plugin storage folder.
It is `~/.logseq/storages/logseq-ai-panel/`: on macOS, open Finder, press **Shift + Command + G** and
enter that path; on Windows, enter `%USERPROFILE%\.logseq\storages\logseq-ai-panel` in File Explorer's
address bar; on Linux, open it in your file manager. Review the file and send only the relevant lines
or that single file to support. The plugin never uploads it automatically.

The file contains one JSON record per warning, including UTC time, warning source,
available versions, public model identifiers, turn IDs, configured limits and relevant
measurements. Known messages are preserved. Unrecognized errors are summarized to avoid
copying chat content, paths or credentials. The most recent 1 MiB is retained across graphs.
Delete the file to clear the history. The next warning creates it again.
