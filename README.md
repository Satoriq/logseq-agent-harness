# logseq-agent-harness

**An AI agent inside Logseq that finds the right notes and does the work, while you decide what it reads and changes.**

tldr; Agent connection to your logseq DB, agent asked to be your thinking companion, work with your notes and you to generate new ideas, solutions and make discoveries. And make Logseq personal private knowledge base. In AI future, when everyone (except government and big corps) have acess to the same models, the most efficient work with them becomes differentiator. I will try to make best tool for that.

What plugin adding is orchestration of different models, tools to work with DB and state-of-the-art (in my humble opinion =)) search.

And read #disclaimer that i'm not responsible if anything leaked to model provider or deleted or anything else, i mean, its free personal opensource project, i dont want to get sued because of it or smth.

Privacy and security
I tried my best to make it private, i have 900+- privacy tests and evals, like calling tools that model have access to and trying to acess #private information form different angles and flows, but nothing is perfect and i cant garantee that nothing ever get past filters. I will continue to improve it as plugin develops.

I disabled shell and file acess to codex cli and claude code cli agents, so it should be signigicantly safer that your vscode extension plugin. It should only read, write text and call logseq DB tools throught Orchestrator, but nothing is perfect and i cant garantee 100% security while working with agents. And some subagents and workflows (Ultracode mode in claude) tried to get around limits. I will improve security as plugin develops.

Text bellow is generated stuff, but you can check cool pictures to understand approx how it works.

## How it works

Click a picture to open it in full size, then zoom in.

### The Orchestrator

The Orchestrator is a local program bundled with the plugin. It runs outside the Logseq plugin sandbox. It runs Claude Code and Codex, calls Ollama and API models, and gives them tools for your graph.

[![How the Orchestrator works. On your computer, a message goes from Logseq through the door check to the chat manager, and then to the model. The model asks for notes or a change, the Orchestrator's tools read your graph, and every result passes the privacy guard before the chat manager or the MCP server gets it. Changes wait on an approval card. An example below follows one question through Claude Code, a connected app, an API model and Ollama.](docs/orchestrator-diagram/orchestrator.png)](docs/orchestrator-diagram/orchestrator.png)

Click the picture to open it at full size. The dark outline is the Orchestrator. Purple arrows go out to
the internet, teal arrows come in, and yellow protects your notes.

A model never opens your graph itself. It asks the Orchestrator, and the two yellow parts decide what happens:

- **Notes** pass the privacy guard right after the Orchestrator reads them, before they go into a prompt, a tool result or
  an MCP app. It takes out notes your privacy rules hide, and text with your banned words unless you accept it on a
  card. Claude, Codex, API models and MCP apps get the cloud rules, and Ollama gets the local rules. Raw graph tools,
  off until you turn them on, skip the rules but not the banned words. What you type in a chat is sent as you wrote
  it.
- **Writes** wait on an approval card in the panel. By default three things skip it: a memory saved from what you
  typed, an `@ai` answer written under its note, and progress on a plan you already approved.
  [Automatic approval](#what-you-can-do) is off until you turn it on.
- **MCP** is how Claude Code and Codex (CLI) run the Orchestrator's tools themselves during a chat, with a token that ends
  with the reply. Claude Desktop and ChatGPT (App) can also connect from outside, each with its own token and always
  under the cloud rules. Ollama and API models put a tool call (the tool's name and its input) in their reply, and the
  chat manager runs that tool for them. These are the Orchestrator's own tools, not the Logseq CLI itself, and notes are
  filtered inside them, before a result goes back.

The code is in [`orchestrator/src/`](orchestrator/src/README.md), starting from
[`orchestrator-runtime/index.ts`](orchestrator/src/application/orchestrator-runtime/index.ts). The chat manager in the picture is
[`turn-runner/`](orchestrator/src/chats/turn-runner/index.ts).

The **browser-local** engine needs none of this. It runs small models on WebGPU inside Logseq, reads your graph through Logseq's own
API, and shares the privacy and approval code with the Orchestrator.

### Note search

Orchestrator chats search on demand. When the model needs your notes, it starts with both `search_knowledge` for meaning
and `search_blocks` for words. Browser-local chats can get automatic matches. Claude and Codex quick replies to `@ai` receive only the question.

When a graph opens, two background workers build independent BM25F word indexes in RAM for local and cloud models.
A block can match through its page, parents, children, tags or links. Adjust the weights in **Plugin settings → BM25 lexical search**.
Word search works while the workers start, even without an embedding model. With the vector index available,
`search_knowledge` combines word and vector matches, showing duplicates once. With **Filter search results** on, the relevance agent reviews every nonempty search, with word matches first and then vector matches. With it off, Reciprocal Rank Fusion returns up to 10 matches by default. Open the search icon and adjust **Fused results** to change this limit.

The persistent index stores vectors, visibility markers, hashes and block IDs. Rebuild older indexes once for cloud vector search. The temporary indexes hold filtered text and word statistics
until the graph closes or changes. Each hit is checked against the live graph before the model sees it.
[See how the workers handle updates and privacy](docs/lexical-search.md).

[![How Normal and Kraken search notes. With the relevance filter on, word matches come first and fusion is skipped. With it off, Reciprocal Rank Fusion uses a configurable limit of 10 matches by default.](docs/images/note-search.png)](docs/images/note-search.png?raw=true)

### What the harness adds

A harness is the program around a model that makes it an agent: it builds the prompt, runs the tools, asks for permission
and repeats until the task is done. Claude Code and Codex are harnesses for code. This project, which Logseq shows as
**Logseq AI**, puts a second harness around them, for notes and thinking:

- **Its own subagent.** `logseq-assistant` replaces the built-in subagents of Claude Code and Codex, for security and privacy. It
  reads many notes and web pages and returns only the results.
- **Work that gets finished.** In Continue mode a separate checker agent keeps a checklist and sends the work back until every
  result is there or the final goal is met.
- **Two providers on one task.** Codex can check Claude's work or take over at a usage limit, and the other way around.
- **Safety in code.** No shell, no files, a privacy guard on every note, and a card for changes that is refused if the note
  changed in the meantime.
- **Any model.** Claude, Codex, Ollama and API models get the same tools and rules, and so do Claude Desktop and ChatGPT.

<a href="docs/images/harness-light.svg?raw=true">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/images/harness-dark.svg">
    <img alt="Three layers. On top is Logseq with the AI panel and your graph. In the middle is logseq-agents-harness with eight groups. Context: a prompt for thinking; goals, memory and skills; and size limits. Tools: over 40 graph tools, search in your Logseq graph, the web and MCP services. Subagents: logseq-assistant, which replaces the built-in subagents of Claude Code and Codex, Kraken and a cloud adviser. Long work: Continue mode with a checker agent, two providers on one task, goals and plans. Background work: @ai in a note, jobs and investigations. Permissions and sandbox: a closed room, a privacy guard, approval cards and a defence against injected instructions. Checks: sources, records on your computer and evals. Models and apps: Ollama and API models, small models inside Logseq, and other AI apps. At the bottom is the standard agent, Claude Code or Codex: its model and loop are kept, its system prompt, subagents and file tools are replaced, and its shell and file access are turned off." src="docs/images/harness-light.svg">
  </picture>
</a>

[The agent harness](docs/HARNESS.md) goes through each part, follows one message step by step and shows the test results,
with links to the code.

## What you can do

<img align="right" width="300" alt="Logseq AI chat panel" src="plugin/test/ui/visual.spec.ts-snapshots/dark-rail-empty-chromium-darwin.png">

**Find and understand**

- Ask about your whole graph, the open page, the blocks you select, or attached PDFs, images and text.
- Search by meaning, by words, by links, by date, or inside one project.
- Set the passes, limits and link depth of each chat's search, and save them as modes.
- Follow connections with Kraken mode, or run an **investigation**: one question over hundreds of notes.

**Change your notes**

- Create, edit, move, rename and delete blocks, pages and tasks, and set tags and properties.
- Review each change on a card. **Undo** takes an applied change back.
- In Codex and Claude chats, choose **+ → Plan mode** or type `/plan Sort my trip notes`. The Orchestrator allows reads only and turns off web search. Review the plan, then send a normal message to carry it out.
- Choose **+ → Goal** or type `/goal Sort my trip notes and verify the result`. The Orchestrator starts another run only when the model reports progress and requests more work. Runs share one reply and the usual approvals. Codex allows five runs. Under **Settings → Claude Code goal mode**, enter any positive whole number for the run limit (default 10), then choose how often to report progress and whether to stop at the first verified milestone or finish the full goal. Optional completion criteria are sent to Claude for every `/goal` request. Additional runs use tokens. Press **Stop** to cancel. Both commands skip Kraken for that message.

**Let it work by itself**

- Write `@ai` in a block or comment, and the answer appears under it.
- Start a **job** once, on a schedule, when a note changes, or from a `#job` task.
- Use [Continue mode](docs/GUIDE.md#continue-mode) to resume a Claude or Codex request after a usage limit.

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
`logseq-agent-harness-<version>.zip` from [GitHub Releases](https://github.com/Satoriq/logseq-agent-harness/releases), unpack it, turn on
Logseq's Developer mode, and choose **Plugins → Load unpacked plugin**. Select the unpacked folder containing
`package.json`. Open chat in Logseq or the separate app to review the terms. The panel, commands and background work require acceptance.

#### Install the latest release from a terminal

Use this option to skip the browser download and avoid having to run individual scripts from the plugin folder.
Paste **one block** into a terminal from any folder. It downloads the latest release, checks its SHA-256 checksum
and unpacks it into a new folder in your home directory. No administrator rights are needed.

**macOS or Linux** (Terminal with Bash, curl, unzip and either shasum or sha256sum)

```bash
bash <<'INSTALL'
set -eu
repo=https://github.com/Satoriq/logseq-agent-harness/releases
latest=$(curl -fsSL -o /dev/null -w '%{url_effective}' "$repo/latest")
tag=${latest##*/}
[[ $tag =~ ^v[0-9]+\.[0-9]+\.[0-9]+$ ]] || exit 1
zip="logseq-agent-harness-${tag#v}.zip"
folder="$HOME/Logseq-AI-${tag#v}"
cd "$(mktemp -d)"
curl -fsSLO "$repo/download/$tag/$zip"
curl -fsSLO "$repo/download/$tag/$zip.sha256"
if command -v sha256sum >/dev/null; then
  sha256sum -c "$zip.sha256"
else
  shasum -a 256 -c "$zip.sha256"
fi
mkdir "$folder"
unzip -q "$zip" -d "$folder"
echo "Load this folder in Logseq: $folder"
INSTALL
```

**Windows** (PowerShell)

```powershell
& {
  $ErrorActionPreference = 'Stop'
  $release = Invoke-RestMethod 'https://api.github.com/repos/Satoriq/logseq-agent-harness/releases/latest'
  $version = $release.tag_name -replace '^v', ''
  if ($version -notmatch '^\d+\.\d+\.\d+$') { throw 'Unexpected release version' }
  $name = "logseq-agent-harness-$version.zip"
  $zip = Join-Path $env:TEMP "$([guid]::NewGuid()).zip"
  $folder = Join-Path $HOME "Logseq-AI-$version"
  $url = ($release.assets | Where-Object name -eq $name).browser_download_url
  Invoke-WebRequest -UseBasicParsing -Uri $url -OutFile $zip
  Invoke-WebRequest -UseBasicParsing -Uri "$url.sha256" -OutFile "$zip.sha256"
  $expected = (Get-Content -LiteralPath "$zip.sha256" -Raw) -split '\s+'
  if ((Get-FileHash $zip -Algorithm SHA256).Hash -ne $expected[0]) { throw 'Checksum mismatch' }
  New-Item -ItemType Directory -Path $folder | Out-Null
  Expand-Archive -LiteralPath $zip -DestinationPath $folder
  Write-Host "Load this folder in Logseq: $folder"
}
```

In Logseq Desktop, enable **Developer mode**, choose **Plugins → Load unpacked plugin** and select the folder
printed at the end. Open chat in Logseq or the separate app to review the terms. Keep the folder in place because Logseq runs the plugin from it.
If that version's folder already exists, the commands stop before overwriting it.

In **Plugin settings**, choose **Install** under **Orchestrator service**. If your release offers a separate app window, you can install it from the same settings page once
the Orchestrator connects. You can close the terminal after loading the plugin.

### 2. Start the Orchestrator

Skip this step if you only want the small models inside Logseq.

#### How the Orchestrator starts

Open **Plugin settings → Orchestrator service**, or **Engine** in the panel.

- **Start** runs the Orchestrator for this session. It stops after three idle minutes once clients disconnect and active work finishes.
- **Install** also starts it at every login. **Uninstall** removes that and keeps your chats and settings.
- **Connect** joins an Orchestrator that is already running.
- The Orchestrator works with one Logseq window at a time and with the graph that window shows. Open the panel or the Logseq AI
  app from a window, and the Orchestrator moves there. **Graph of the Orchestrator** under **Orchestrator service** and in the
  **Engine** window shows its graph and lets you choose another open one. A connection of Claude Desktop, Codex or ChatGPT answers only while that is its graph.
- **Copy setup command** is for when the buttons fail. Check the path, paste the command into Terminal or PowerShell, and
  press Enter.

The Orchestrator runs on Logseq's own Node runtime or on Node 24 or newer. No administrator password is needed. The guide has
[the steps on each system, the log files and what to do when setup fails](docs/GUIDE.md#starting-the-orchestrator).

### 3. Pick a model

One of these is enough. Choose a default in **Plugin settings → Models**, or pick one per chat under the prompt.

| Model                 | What you need                                                                                                                              | Where it runs                     |
| --------------------- | ------------------------------------------------------------------------------------------------------------------------------------------ | --------------------------------- |
| **Claude**            | Claude Desktop, [Claude Code CLI](https://code.claude.com/docs/en/overview) VSCode extension signed in                                     | Anthropic, on your Claude account |
| **Codex**             | The [Codex CLI](https://help.openai.com/en/articles/11369540-using-codex-with-your-chatgpt-plan), ChatGPT app, VSCode extension, signed in | OpenAI, on your ChatGPT account   |
| **API provider**      | Your key for Anthropic, OpenAI, Google Gemini, xAI, DeepSeek, Mistral or OpenRouter, in **Plugin settings → API keys**                     | That provider                     |
| **Ollama**            | Ollama with a model that can use tools                                                                                                     | Your computer                     |
| **Small local model** | WebGPU, and one download in **Plugin settings → Chat models on this computer**                                                             | Your computer, inside Logseq      |

Small local models have a short context and no web search or memory. They suit short questions about a page better than long
research. [More about each model](docs/GUIDE.md#models).

### 4. Build the note index

In **Plugin settings → Note search (RAG)**, press **Download & build the index**.
This downloads EmbeddingGemma 2 once (316 MB) and reads your graph on your own graphics chip. You can go on working, and a build that
stops goes on later. After that, edited notes are updated by themselves. It needs WebGPU, but not the Orchestrator.

Now ask something. [Pictures, search scope and similarity thresholds](docs/GUIDE.md#note-search) are optional.

### 5. Use your notes in Claude Desktop, Codex or ChatGPT (optional)

These apps can use the same tools through MCP, with the same privacy rules and approval cards. Each graph gets a connection of its own:

1. Open the graph in Logseq, and then **Plugin settings → Connected apps**.
2. Beside the app, press **Connect "Demo"**. The button has the name of your graph.
3. Quit the app and open it again. It now has a server named after the graph, here `logseq-Demo`.
4. Name the graph when you ask: "Find my trip notes in Demo."

To add another graph, open it in the same window and connect it too. A connection never reads or changes another graph. It answers
while the window that has the Orchestrator shows its graph. At any other time it refuses and says why, and the settings show it as **Paused**.

ChatGPT's site also needs OpenAI's tunnel program and a key: [the steps](docs/GUIDE.md#chatgpt-through-openais-tunnel).
[What connecting changes](docs/GUIDE.md#claude-desktop-through-mcp).

## Voice input

Click the mic under the prompt, speak, and click it again. A speech model on your computer writes the text into the draft, and
nothing is sent until you press Send. Install one first in **Plugin settings → Voice input**. Parakeet Ultra knows 25 European languages, Ukrainian, Russian and English among them.
Cohere Transcribe 2 Nano knows 14 and is smaller.

**On macOS, Logseq records only silence** when you open it from the Dock, because it is signed without the microphone
permission (checked with 2.0.4). The fix is **Logseq + Mic**, a small app that opens Logseq with that permission:

1. Click **Set up Logseq + Mic** in the panel's microphone dialog. Without the Orchestrator, click **Copy command** and run it in Terminal.
2. Quit Logseq (⌘Q) and open it again from the Dock.
3. Click **Allow** when macOS asks about the microphone.

The guide has [the models, how Logseq + Mic works, how to undo it, and Windows and Linux](docs/GUIDE.md#voice-models-and-the-microphone).

## Ultracode (experimental)

**Ultracode** is the last level in the **Effort** menu of Claude models that run through Claude Code. It works differently from the
other levels: it turns on Claude Code's **Workflows** mode, in which Claude writes a small script that starts several agents, and
they work on parts of your question at the same time.

We have looked into this mode only briefly. **We can't promise that these agents always stay within their limits.** We can't rule out
that one changes something on your computer or gets access to private notes.

- **What our tests showed.** The agents had no terminal and no access to files. They should use only the Orchestrator's own tools, and calls to
  tools that were not allowed were refused. A page hidden by a privacy rule stayed hidden, and a change to a note waited for approval.
- **What is still open.** These were a few short tests, with one small model and one version of Claude Code. The mode needs
  more investigation, and an update of Claude Code can change how it works.

If that is a risk for you, use **Extra high** or a lower level, which don't use Workflows. Ultracode also uses much more of your Claude plan.

## Privacy, data, and control

- **Model choice determines where messages go.** Browser-local models run inside Logseq and Ollama runs locally.
  Claude, Codex and API providers receive requests in the cloud. Connected apps use cloud privacy rules.
  A local chat can still share data through an approved service call, a provider switch or optional chat archiving.
- **Set access for each graph under Plugin settings → Privacy rules.** Add tags, page names, properties or
  expressions under **Hide these notes from**. A new rule hides matches from cloud models. Tick **Local models**
  to hide them from both. **Share only some notes with cloud models** limits cloud access to matches when filled.
  Hiding rules take precedence and cover child tags through Logseq’s **Extends**.
  Check that `#private` is on the hiding list before relying on it. On individual notes,
  `ai-access:: local-only` excludes cloud models and `ai-access:: none` excludes all models.
- **Note search checks again at use.** Only the vector index persists between sessions. Every hit is re-read
  from the live graph and re-filtered for the asking model, so a stale vector can't surface hidden,
  banned or deleted text.
- **Diagnostics stay content-free.** `traces.jsonl` records only turn/step IDs, durations, numeric
  counts, and compact error codes. It is removed with its chat; it is not another transcript or
  plaintext-note store.
- **Banned words catch what rules can't.** Privacy rules work on pages, tags and properties; a
  banned-words list (words, phrases or `/regex/`) checks the words in note results, attached notes,
  memory and attached files before a model gets them. A match waits on a card: Deny or Accept each
  block, or Abort the question. An Accept counts for that exact text and that one model provider or app.
- **Attached files are checked for banned words too, as a help and not a guarantee.** The Orchestrator
  checks the file name, and the text of PDF, `.txt` and `.md` files. It cannot check text inside pictures. PDF pages without
  text you can select, such as scans, cannot be checked either: a card names them, and the PDF stays back unless you accept it.
  The Orchestrator also withholds the entire PDF if its text can't be read, reaches the limit or has a match you deny.
  The Orchestrator checks chat instructions. Messages you type directly are sent as written.
- **Review changes.** Orchestrator chat edits ask by default. **Changes made in chats**, **Connected apps**,
  `@ai` and jobs have separate permissions. Browser-local chat edits always require review. Enabling a graph
  for Orchestrator writes is separate from the approval settings. An `@ai` reply itself appears under the request.
- **Check both memory settings.** In **Chat memory**, finished cloud-only Orchestrator chats are saved to
  **AI chats memory** by default. Local and mixed chats are opt-in. Saved project chats can be available to
  connected apps through **Saved chats** in the project connection settings. Claude Desktop, Codex and
  ChatGPT, when connected to a whole graph, can read **AI Memory** and all saved chats that cloud models may read.
  In **Personal memory**, choose
  **Always ask** to review new details and edits to **AI Memory**. Deletions always ask.
  See [Memory and saved chats](docs/GUIDE.md#memory-and-saved-chats) for sharing and deletion controls.
- **A local model warns before it writes where cloud models can read.** It may have used private notes, so the card says so
  and offers **Deny**, **Allow for this chat** and **Allow**. **Allow for this chat** hides only this warning, until the Orchestrator or
  Logseq restarts. Your approval settings still decide whether a change needs a card.
- **The local endpoint is not public.** The Orchestrator listens on loopback (`127.0.0.1`). Chat and graph access require a token.

## Requirements

- Logseq Desktop with a DB graph open.
- One model from [step 3](#3-pick-a-model).
- For note search, voice input and small local models: WebGPU. Run **Logseq AI: Check GPU readiness** from the Command
  Palette to check.
- For the Orchestrator: macOS, Windows or Linux, and the local Logseq CLI, which it uses to read and change your graph. It is used
  on macOS. Windows and Linux are supported, but not yet tested on real computers.

## Troubleshooting

| Problem                                                  | What to try                                                                                                                                                         |
| -------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| The panel says the Orchestrator is offline               | Open **Orchestrator service** and press **Start** or **Turn on**. If both launchers fail, use **Copy setup command**.                                               |
| The Orchestrator is running but the panel cannot connect | Press **Connect** in **Orchestrator service**. Check the local Orchestrator URL and that the running Orchestrator belongs to this plugin folder.                    |
| Claude or Codex is not listed                            | In a normal terminal, start the CLI and finish its sign-in first. Then open **Engine** in the panel, or run Orchestrator `doctor` to check the CLI path.            |
| Claude Desktop has no Logseq AI tools                    | Look at its row in **Plugin settings → Connected apps**, press **Repair** if it is there, then fully quit and reopen Claude Desktop.                                |
| An app says its request was refused                      | The message says why, and so does the line of that graph under **Connected apps**. If another graph is open, open the panel in the window that shows the right one. |
| No browser-local models, or note search won't build      | Run **Logseq AI: Check GPU readiness**: both need WebGPU. Then install a model or build the index from **Plugin settings → Note search**.                           |
| A cloud model cannot see a note                          | Check **Privacy rules**, inherited tags, `ai-access` and the search scope in **Context**.                                                                           |
| Dictation says macOS blocks Logseq's microphone          | Set up Logseq + Mic and open Logseq from the Dock: see [Voice input](#voice-input).                                                                                 |
| A result was cut short, or you want to report a bug      | See [Warning diagnostics](docs/GUIDE.md#warning-diagnostics) for the log file and what to check before you share it.                                                |

## Development

| Folder                                        | What is in it                                                     |
| --------------------------------------------- | ----------------------------------------------------------------- |
| [`plugin/`](plugin/README.md)                 | Panel, settings, note index and browser-local engine              |
| [`orchestrator/`](orchestrator/src/README.md) | Local service for chats, models, graph tools, jobs and MCP        |
| [`core/`](core/README.md)                     | Shared privacy, approval, tool and graph-reading code             |
| [`helper/`](helper/README.md)                 | Optional Electron app around the same panel                       |
| [`plugin/evals/`](plugin/evals/README.md)     | Tests with known answers for search, tools, privacy and the agent |

Use Node 26 or newer for development. Run these commands from the repository root.

```bash
npm ci --ignore-scripts
npm --prefix plugin ci --ignore-scripts
npm run verify
npm run test:core
npm --prefix orchestrator test
npm --prefix plugin run build
npm --prefix plugin test
```

The packaged Orchestrator runs on Node 24+ without a separate npm install. The plugin build stages the Orchestrator,
PDFium and shared core, bundles the panel and helper, and generates third-party notices.

See the [developer handoff](docs/HANDOFF.md) for architecture and troubleshooting, [testing guide](docs/TESTING.md)
for privacy, visual and desktop checks, and [release steps](marketplace/SUBMISSION.md) for packaging and publishing.

## Security and privacy problems

Found a way that private notes can leak? Please report it privately, not in a public issue. [SECURITY.md](SECURITY.md)
says how, and what happens next.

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
A bug or a prompt injection could cause the plugin to send private notes to a model or change
them without your permission. Keep information that must stay confidential out of any graph
you use with this software.

**Third parties.** Cloud models and services (Claude, Codex, API providers, Claude Desktop and
others) receive and process what is sent to them under their own terms and privacy policies. The
authors do not control them and are not responsible for what they do with your data, for their
availability, or for their charges.

**Work notes and other people's data.** Your notes can hold data about other people or that belongs to your employer
or clients. Send it to a model provider only if you have the right to, for example under data protection law, a contract
or your employer's rules. The software is not meant for medical, legal or other regulated records.

**AI output.** Answers and proposed changes come from AI models. They may be wrong, incomplete or
harmful. Check them before you rely on or approve them.

**Your responsibility.** You alone decide whether to use the software, which graphs and notes it can
access, which models and providers it uses and which changes it applies. Back up your graph before
use.

## License

[MIT](LICENSE). The license's warranty and liability terms apply in full.
