# Logseq AI

**An AI agent inside Logseq that finds the right notes and does the work, while you decide what it reads and changes.**

Ask a question in your own words, and Logseq AI finds the notes that answer it, even when you wrote them in other words
or another language. The answer has small numbers that open the exact blocks it came from. Then let it do the work: write
and reorganize pages, turn a meeting into tasks, fix tags and properties across hundreds of blocks. By default,
each change to your notes waits on a card until you accept it. You don't have to sit in a chat for this. Write `@ai` in
a note, set a `#job` task to **Doing**, or give it a schedule, and the agent works in the background while Logseq is open.

It works well because the search comes first. This is retrieval-augmented generation (RAG), and it runs on your own
computer: a small model, EmbeddingGemma 2, turns every note into a vector, a list of numbers that stands for its meaning.
Your question becomes a vector too, the closest notes are picked, and rare exact words such as a name or an invoice number move a note
up. The model gets those notes with your question, so it answers from what you wrote. If they aren't enough, it
searches again through its tools: by meaning, by exact words, or along links and backlinks. One button, **Kraken mode**, sends a second
agent several links deep before the answer, and it got a perfect score in our
[agent tests](plugin/evals/README.md#agent-evals): Claude Sonnet with Kraken answered 45 of 45 questions right over
invented notes, ten of them made so that a quick look gives the wrong answer. You choose who answers: Claude, Codex, an API
model, Ollama, or a small model that runs inside Logseq. Your privacy rules are applied in code before any of them gets
a note.

## How it works

Click a picture to open it in full size, then zoom in.

### The whole app

Green is your computer and blue is the internet. Follow the numbers from 1 to 7.

[![The whole app in two zones. On your computer: you ask in the panel, by voice, in the Logseq AI app, with @ai or with a job. The Bridge checks the message in, gathers notes and context, and applies the privacy rules. The model you picked answers. Its tools search for more notes, which pass the privacy rules again, or propose a change, which waits on an approval card. A small model inside Logseq can answer without the Bridge. On the internet: online models, web search, connected MCP servers, the models of connected apps, and downloads. Two lists show what stays on your computer and what goes out. Below are details of note search, Kraken, jobs and the code folders.](docs/architecture/architecture.png)](docs/architecture/architecture.png?raw=true)

### Note search

The index holds vectors and block ids, never the text of a note. Each found note is read again from your graph and
checked for the model that asks, so an old index can't bring back a note that you hid or deleted.

<a href="docs/images/search-light.svg?raw=true">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/images/search-dark.svg">
    <img alt="Note search in three steps. Once: notes from your graph pass the privacy guard, are cut into pieces, and EmbeddingGemma 2 turns each piece into a vector for the index. For every question: the same model turns the question into a vector, the notes are ranked by meaning with a lift for rare words, and the privacy guard reads the best notes fresh from the graph for your model. When the model wants more: it searches by meaning, by words or by links, and those notes pass the privacy guard too." src="docs/images/search-light.svg">
  </picture>
</a>

### The Bridge

The Bridge is a small local program that comes with the plugin. It exists because a Logseq plugin can't start programs or
keep secrets safely. It runs Claude Code and Codex, calls Ollama and API models, and gives them tools for your graph.

<a href="docs/images/bridge-light.svg?raw=true">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/images/bridge-dark.svg">
    <img alt="Map of the Bridge. Messages go from the AI panel in Logseq through a door check and the chat manager to a model. Tool calls come back through the MCP server or the chat manager. Both reach the graph tools only through the privacy guard, so models and MCP apps get filtered notes. Reads use the Logseq CLI. Writes wait on an approval card first." src="docs/images/bridge-light.svg">
  </picture>
</a>

A model never opens your graph itself. It asks the Bridge, and the two yellow boxes decide what happens:

- **Notes pass the privacy guard on every way out:** in the prompt, in tool results and to connected apps. Claude, Codex, API
  models and connected apps get the cloud rules. Ollama gets the local rules. Raw graph tools, off until you turn them on,
  skip the rules but not the banned words.
- **Changes wait on an approval card.** A few things are saved without one, such as an `@ai` answer under its note:
  see [Privacy, data, and control](#privacy-data-and-control).
- **MCP is how the tools are called.** Claude Code and Codex get a token that ends with the reply. Claude Desktop and
  Codex can also connect from outside, each with a token of its own. For Ollama and API models the Bridge runs the tools itself.

The **browser-local** engine needs none of this. It runs small models on WebGPU inside Logseq, reads your graph through Logseq's own
API, and shares the privacy and approval code with the Bridge.

## What you can do

<img align="right" width="300" alt="Logseq AI chat panel" src="plugin/test/ui/visual.spec.ts-snapshots/dark-rail-empty-chromium-darwin.png">

**Find and understand**

- Ask about your whole graph, the open page, the blocks you select, or attached PDFs, images and text.
- Search by meaning, by words, by links, by date, or inside one project.
- Follow connections with Kraken mode, or run an **investigation**: one question over hundreds of notes.
- **Pin an answer** and get told when newer notes may change it.

**Change your notes**

- Create, edit, move, rename and delete blocks, pages and tasks, and set tags and properties.
- Review each change on a card. **Undo** takes an applied change back.
- Press **Plan first**, and an agent reads your notes and plans before the work starts.

**Let it work by itself**

- Write `@ai` in a block or comment, and the answer appears under it.
- Start a **job** once, on a schedule, when a note changes, or from a `#job` task.
- Get a summary of each finished week and month of your journal.

**Make it yours**

- Keep a chat in a **project** with its own goals, decisions and instructions.
- Reuse instructions as **skills**, and set your goals, memory and global prompt. Skills, goals and memory are normal Logseq pages.
- Connect other services through MCP, or use your Logseq tools from Claude Desktop and Codex.
- Dictate with a speech model on your computer.
- Keep the chat above every other app with the optional Logseq AI app.

The [user guide](docs/GUIDE.md) explains each of these.

<br clear="right">

## Quick start

You need Logseq Desktop with a **DB graph**. Logseq Web and file-based graphs are not supported.

### 1. Install the plugin

Install **Logseq AI** from Logseq's Marketplace when it is available there. Until then, download
`logseq-ai-panel-<version>.zip` from [GitHub Releases](https://github.com/Satoriq/logseq-llm/releases), unpack it, turn on
Logseq's Developer mode, and choose **Plugins → Load unpacked plugin**.

### 2. Start the Bridge

Skip this step if you only want the small models inside Logseq.

#### How the Bridge starts

Open **Plugin settings → Bridge service**, or **Engine** in the panel.

- **Start** runs the Bridge for this session. It stops three minutes after the last use.
- **Install** also starts it at every login. **Uninstall** removes that and keeps your chats and settings.
- **Connect** joins a Bridge that is already running.
- **Copy setup command** is for when the buttons fail. Check the path, paste the command into Terminal or PowerShell, and
  press Enter.

The Bridge runs on Logseq's own Node runtime or on Node 24 or newer. No administrator password is needed. The guide has
[the steps on each system, the log files and what to do when setup fails](docs/GUIDE.md#starting-the-bridge).

### 3. Pick a model

One of these is enough. Choose a default in **Plugin settings → Models**, or pick one per chat under the prompt.

| Model                 | What you need                                                                                                          | Where it runs                     |
| --------------------- | ---------------------------------------------------------------------------------------------------------------------- | --------------------------------- |
| **Claude**            | Claude Desktop or the [Claude Code CLI](https://code.claude.com/docs/en/overview), signed in                           | Anthropic, on your Claude account |
| **Codex**             | The [Codex CLI](https://help.openai.com/en/articles/11369540-using-codex-with-your-chatgpt-plan), signed in            | OpenAI, on your ChatGPT account   |
| **API provider**      | Your key for Anthropic, OpenAI, Google Gemini, xAI, DeepSeek, Mistral or OpenRouter, in **Plugin settings → API keys** | That provider                     |
| **Ollama**            | Ollama with a model that can use tools                                                                                 | Your computer                     |
| **Small local model** | WebGPU, and one download in **Plugin settings → Chat models on this computer**                                         | Your computer, inside Logseq      |

Small local models have a short context and no web search or memory. They suit short questions about a page better than long
research. [More about each model](docs/GUIDE.md#models).

### 4. Build the note index

In **Plugin settings → Note search**, press **Download & build the index**.
This downloads EmbeddingGemma 2 once (316 MB) and reads your graph on your own graphics chip. You can go on working, and a build that
stops goes on later. After that, edited notes are updated by themselves. It needs WebGPU, but not the Bridge.

Now ask something. [Pictures, other search models and score limits](docs/GUIDE.md#note-search) are optional.

### 5. Use Claude Desktop with your notes (optional)

Claude Desktop can use the same tools through MCP, with the same privacy rules and approval cards. On macOS or Linux, run this from the
installed plugin's folder, then quit and reopen Claude Desktop:

```bash
bash scripts/bridge.sh connect claude-desktop
```

[Windows, what it changes, and how to disconnect](docs/GUIDE.md#claude-desktop-through-mcp).

## Voice input

Click the mic under the prompt, speak, and click it again. A speech model on your computer writes the text into the draft, and
nothing is sent until you press Send. Install one first in **Plugin settings → Voice input**. Parakeet Ultra knows 25 European languages, Ukrainian, Russian and English among them.
Cohere Transcribe 2 Nano knows 14 and is smaller.

**On macOS, Logseq records only silence** when you open it from the Dock, because it is signed without the microphone
permission (checked with 2.0.4). The fix is **Logseq + Mic**, a small app that opens Logseq with that permission:

1. Click **Set up Logseq + Mic** in the panel's microphone dialog. Without the Bridge, click **Copy command** and run it in Terminal.
2. Quit Logseq (⌘Q) and open it again from the Dock.
3. Click **Allow** when macOS asks about the microphone.

The guide has [the models, how Logseq + Mic works, how to undo it, and Windows and Linux](docs/GUIDE.md#voice-models-and-the-microphone).

## Privacy, data, and control

The goal is not merely to put a model beside your notes—it is to give you a meaningful boundary
between your graph and that model.

- **Local or cloud is your choice.** Browser-local and Ollama models stay on your computer. Claude,
  Codex, and API providers are cloud models, so only content allowed by the cloud policy can reach
  them.
- **Privacy rules are enforced in code before every graph read,** by both engines, from one shared
  set of rules. Use the per-graph Local, Cloud, and None rule lists in the plugin settings,
  `#private`, or `ai-access:: local-only` / `ai-access:: none` to restrict access. When rules
  conflict, the strictest setting wins. The lists live in the plugin's storage and the Bridge's data
  folder, never in your notes, and models never see them.
- **Note search checks again at use.** The index holds only vectors and IDs. Every hit is re-read
  from the live graph and re-filtered for the asking model, so a stale vector can't surface hidden,
  banned or deleted text.
- **Diagnostics stay content-free.** `traces.jsonl` records only turn/step IDs, durations, numeric
  counts, and compact error codes. It is removed with its chat; it is not another transcript or
  plaintext-note store.
- **Banned words catch what rules can't.** Privacy rules work on pages, tags and properties; a
  banned-words list (words, phrases or `/regex/`) checks the words in note results, attached notes,
  memory and attached files before a model gets them. A match waits on a card: Deny or Accept each
  block, or Abort the question. An Accept counts for that exact text and that one model provider or app.
- **Attached files are checked for banned words too, as a help and not a guarantee.** The Bridge
  checks the file name, and the text of PDF, `.txt` and `.md` files. It cannot check text inside pictures. PDF pages without
  text you can select, such as scans, cannot be checked either: a card names them, and the PDF stays back unless you accept it.
  The Bridge also withholds the entire PDF if its text can't be read, reaches the limit or has a match you deny.
  The Bridge checks chat instructions. Messages you type directly are sent as written.
- **Changes to your notes ask first.** Every change a model proposes to your notes is previewed on a card and
  needs approval by default. Bridge chats can opt into limited auto-approval; browser-local writes always ask.
  Enabling a graph for AI writes is a separate lock from any auto-approval preference.
- **Bridge chats save two things without asking, and you can turn both off** under **Plugin settings → AI memory**:
  - When a chat with a cloud model ends, the whole chat and a summary go to the page **AI chats memory**. Your chat models
    can read that page, connected apps can't. Turn off **Summarize cloud chats in AI chats memory** to stop this. Chats
    with a local model are only saved if you turn that on.
  - Some new or changed memories go straight to the page **AI Memory**. They show as "Remembered: …" with **Undo**. Set
    **Save memories** to **Always ask** to see a card first. Deleting a memory always asks.
- **A local model warns before it writes where cloud models can read.** It may have used private notes, so the card says so
  and offers **Deny**, **Allow for this chat** and **Allow**. **Allow for this chat** hides only this warning, until the Bridge or
  Logseq restarts. Your approval settings still decide whether a change needs a card.
- **The local endpoint is not public.** The Bridge binds to loopback (`127.0.0.1`) and requires a
  token; it does not listen on your network.

## Requirements

- Logseq Desktop with a DB graph open.
- One model from [step 3](#3-pick-a-model).
- For note search, voice input and small local models: WebGPU. Run **Logseq AI: Check GPU readiness** from the Command
  Palette to check.
- For the Bridge: macOS, Windows or Linux, and the local Logseq CLI, which it uses to read and change your graph. It is used
  on macOS. Windows and Linux are supported, but not yet tested on real computers.

## Troubleshooting

| Problem                                             | What to try                                                                                                                                        |
| --------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------- |
| The panel says the Bridge is offline                | Open **Bridge service** and press **Start** or **Turn on**. If both launchers fail, use **Copy setup command**.                                    |
| The Bridge is running but the panel cannot connect  | Press **Connect** in **Bridge service**. Check the local Bridge URL and that the running Bridge belongs to this plugin folder.                     |
| Claude or Codex is not listed                       | In a normal terminal, start the CLI and finish its sign-in first. Then open **Engine** in the panel, or run Bridge `doctor` to check the CLI path. |
| Claude Desktop has no Logseq AI tools               | Confirm the Bridge is running, rerun `connect claude-desktop`, then fully quit and reopen Claude Desktop.                                          |
| No browser-local models, or note search won't build | Run **Logseq AI: Check GPU readiness**: both need WebGPU. Then install a model or build the index from **Plugin settings → Note search**.          |
| A cloud model cannot see a note                     | Review the Local, Cloud, and None privacy rules, plus any `#private` or `ai-access` setting on that note.                                          |
| Dictation says macOS blocks Logseq's microphone     | Set up Logseq + Mic and open Logseq from the Dock: see [Voice input](#voice-input).                                                                |
| A result was cut short, or you want to report a bug | See [Warning diagnostics](docs/GUIDE.md#warning-diagnostics) for the log file and what to check before you share it.                               |

## Development

| Folder          | What is in it                                                                               |
| --------------- | ------------------------------------------------------------------------------------------- |
| `plugin/`       | The panel, the settings, the note index and the browser-local engine                        |
| `bridge/`       | The local program: chats, models, graph tools, jobs and MCP. No runtime dependencies        |
| `core/`         | Privacy, approval, tool and graph-reading code that both engines use                        |
| `helper/`       | The optional Logseq AI app, an Electron window around the same panel                        |
| `plugin/evals/` | [Tests with known answers](plugin/evals/README.md) for search, tools, privacy and the agent |

Each has a README. [`docs/HANDOFF.md`](docs/HANDOFF.md) describes the whole design and the reasons behind it.

```bash
cd plugin
npm ci --ignore-scripts
npm run build          # stages the Bridge and core/, type-checks, bundles
npm test               # unit tests
npm run test:ui        # Playwright visual tests (uses a local Chromium)
npm run release:package
```

The Bridge needs Node 24 or newer, which runs its TypeScript directly:

```bash
cd bridge
node --test --test-timeout=60000 "test/**/*.test.ts"
```

`release:package` creates a Marketplace ZIP and its SHA-256 checksum in `plugin/release/`. Pushing a matching tag such as
`v0.1.0` runs the GitHub workflow that attaches both to a release. See
[marketplace/SUBMISSION.md](marketplace/SUBMISSION.md).

## Disclaimer

Logseq AI is a free, personal project, provided **"as is" and "as available", without warranty of
any kind**, express or implied, including any warranty that it works correctly, keeps your data
private or secure, or is fit for any purpose. By installing or using it you accept all risk and
every term in this disclaimer and in the [license](LICENSE). If you do not accept them, do not
install or use the software.

**No liability.** To the fullest extent permitted by law, the authors and contributors are not
liable for any loss or damage of any kind arising from or connected with the software or its use,
including data loss, corruption or unwanted changes to your graph, disclosure or leakage of private,
personal or confidential information, costs charged by model providers, or any direct, indirect,
incidental or consequential damages. This applies **whatever the cause, including bugs, defects,
failures or design flaws in this software itself**, and even if the authors were told such damage
was possible.

**Privacy features are best effort.** The privacy rules, banned words, approval cards and other
safeguards try to limit what reaches a model and what is changed. They are not guaranteed to work.
They may have bugs, fail, or be bypassed, for example by prompt injection, and private notes may
reach a model or be changed despite them. Do not rely on them to protect information that must
stay confidential; keep such information out of any graph you use with this software.

**Third parties.** Cloud models and services (Claude, Codex, API providers, Claude Desktop and
others) receive and process what is sent to them under their own terms and privacy policies. The
authors do not control them and are not responsible for what they do with your data, for their
availability, or for their charges.

**AI output.** Answers and proposed changes come from AI models. They may be wrong, incomplete or
harmful. Check them before you rely on or approve them.

**Your responsibility.** You alone decide whether to use the software, which graphs and notes it can
access, which models and providers it uses and which changes it applies. Back up your graph before
use.

## License

[MIT](LICENSE). The license's warranty and liability terms apply in full.
