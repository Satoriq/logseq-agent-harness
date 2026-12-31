# Logseq AI panel (plugin)

The chat panel for Logseq DB. One Model menu offers two engines:

- **Browser-local models** run inside Logseq on WebGPU (transformers.js in a worker). They need no
  Orchestrator, read the graph through the Logseq SDK, and propose changes on review cards. Models are
  installed from Settings; each file is checked against a pinned size and SHA-256.
- **Orchestrator models** (Claude, Codex, Ollama, API providers) go through the local Orchestrator (`../orchestrator`)
  on `127.0.0.1`.

Switching a started chat to the other engine copies its text into a new chat there. The note-search
(RAG) index is also built here in the browser and serves both engines.

## Orchestrator startup

After you accept the first-run terms, the panel checks for a running Orchestrator. In **Engine** or
**Plugin settings → Orchestrator service**, choose **Connect** for an existing process, **Start** for
one session or **Install** to run at login. A session can stop after three idle minutes without
clients or work. Browser-local chats can run with the Orchestrator off.

See [Starting the Orchestrator](../docs/GUIDE.md#starting-the-orchestrator) for launch failures and removal,
[desktop startup](../docs/CODEX-AND-STARTUP.md) for runtime selection and the
[installer scripts](scripts/README.md) for each platform.

## Indexing in the background

**Pages scanned** counts pages read so far. **Indexed** counts pages with all their vectors ready.
The chunk counter updates during large pages. Its total grows as the scan finds more work.
Unchanged chunks reuse existing vectors.

Electron can slow timers and animations when the window is hidden. The plugin runs embedding
batches in a worker, but only Logseq controls the window's background throttling. If indexing
slows down when the window is covered, keep it visible or quit Logseq and start it like this on macOS:

```sh
open -a Logseq --args --disable-background-timer-throttling --disable-renderer-backgrounding --disable-backgrounding-occluded-windows
```

On Windows and Linux, start your Logseq program with the same three `--disable-…` switches after its name.

These Chromium switches apply to the whole session and may increase battery use. They cannot
prevent system sleep or guarantee GPU speed. Restart Logseq normally to return to defaults.

## Choose page context in an Orchestrator chat

In **Context**, choose **Page metadata** to share details such as names, tags, properties and dates.
Choose **Full page text** for the main page or the right sidebar to attach permitted text once.
The switch resets when the Orchestrator accepts the next message in that tab, including a queued message.
Preview leaves it on. Privacy rules and context limits still apply.

To keep a specific passage available across messages, right-click its block in Logseq and choose
**Ask Logseq AI about this block**. This pins the block and its children to the active chat tab.
The pin stays when you navigate to another page. Click its **×** above the message box to remove it.

## Inspect a message

Write a draft and choose **+ → Preview context**. Expand a section to read its text. A preview leaves
the draft intact. The panel checks the graph and retrieval results again on Send. Blocks awaiting
content review stay out of the preview. For a browser-local model that has not loaded yet, the final
tokenizer pass can trim notes and history.

Enable **Show Turn Inspector** in plugin settings. It is off by default. After sending, click the
token counts beside **Activity** or **Inspect turn context** when no counts are available. Recent receipts hold the initial text prepared by the app in memory for up to 15 minutes
(32 turns or eight million characters per engine, whichever fills first). The breakdown estimates four
characters per token. Provider totals can include earlier session context, cached input, tools and media.
The inspector excludes binary data, provider internals and later tool calls.

Click the gear beside **Effort** and choose **Instructions for this chat**. Enter your instructions
and select **Apply to this chat**. To remove them, clear the field and apply again.

## Build

Use Node 26 and run these commands in `plugin/`.

```bash
npm ci --ignore-scripts
npm run build
```

The build stages the Orchestrator and shared core, checks types and bundles the panel and helper.
In Logseq, enable Developer mode and load `plugin/` as an unpacked plugin. Follow the
[desktop checks](../docs/TESTING.md#load-the-build-and-connect) to verify the connection.

| Command                   | What it does                                                              |
| ------------------------- | ------------------------------------------------------------------------- |
| `npm run typecheck`       | TypeScript checks for `src/` and `evals/`                                                |
| `npm test`                | unit tests (`test/*.test.ts`, Node's test runner)                         |
| `npm run test:ui`         | Playwright visual tests of the panel against a local harness (`test/ui/`) |
| `npm run release:package` | build, test and write the Marketplace ZIP and checksum to `release/`      |

When the bundle changes, update the version in `package.json` and the lockfile, and match the
`?__v__=` value in `index.html`. Logseq caches the bundle URL. See the
[release checklist](../marketplace/SUBMISSION.md#release).

## Source

See [`src/README.md`](src/README.md) for the folder map and dependency rules. In short: `src/app/`
wires Logseq, `src/chat/` and `src/panel/` are the UI, `src/settings/` the settings page,
`src/transport/` the Orchestrator client, and `src/engine/` the browser-local engine. Shared privacy,
approval and tool code comes from `../core/src/`.

### Steering Codex

During a running Codex App Server reply, send `/steer focus on the dates` to update the current task.
Only the text after the command is sent. Attachments are unsupported and no new page context is added.
A regular message still queues behind the current reply. The Orchestrator rejects steering if the original
turn has ended or the CLI is running in compatibility mode.

Steering needs a file login and symbolic links for the Codex App Server. If Windows denies
symlink creation, check **Developer Mode**. Keychain-only logins also use compatibility mode.

See [Codex sessions and desktop startup](../docs/CODEX-AND-STARTUP.md) for runtime requirements.
