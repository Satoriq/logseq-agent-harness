# Projects

The final plan, approved on 2026-12-22. It replaces the first version from the day before.
Read [`HANDOFF.md`](HANDOFF.md) and [`CODE-STANDARDS.md`](CODE-STANDARDS.md) before working on a step.

**Status:** all nine steps are built (Bridge 0.28.157, panel 0.30.208, plugin 0.1.184) and wait for the user's test in Logseq.
[`TESTING.md`](TESTING.md) has a section for each. "What came out differently" below lists where the code departs from this plan.

A project is one thing that the panel, note search and Claude Code all understand: what was decided, when and why, what is
still open, and which chats, meetings, documents and designs belong to it. Before this, a chat knew only the open pages and
AI Memory, search covered the whole graph, and connected apps saw everything the privacy rules allow.

## What came out differently

| Planned                                                 | Built                                                                                            | Why                                                                |
| ------------------------------------------------------- | ------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------ |
| Four headings at the start                              | All headings                                                                                     | The user asked for it on 2026-12-22                                |
| "Only this project" switch for Claude Code              | **Graph access**: Project (default) or Full graph                                                | The user asked for it on 2026-12-22                                |
| Meetings and documents on pages inside the project page | Normal pages, linked under "Meetings" and "Documents". Such a linked page belongs to the project | The CLI can't make a page inside a page                            |
| Imported meetings are collapsed                         | They are open                                                                                    | The CLI can't collapse a block                                     |
| Facts of a decision as properties (`decided::`)         | Lines under it: `Decided: 2026-11-03`                                                            | No new properties in the graph, and they are easy to write by hand |
| "Not confirmed until you tick it"                       | A line `Confirmed: no`. Deleting it confirms the record                                          | The same reason                                                    |
| `#private` on a heading covers linked pages             | The import marks new pages itself. For older ones, the project card offers **Make private**      | A mark covers only what is under it, not what it links to          |
| Images inside a Notion export                           | Not imported                                                                                     | Only the text is read                                              |

## What changed since the first version

| #   | Problem                                                                                                                                                                                           | Now                                                                                                                                                             |
| --- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1   | **Every page linked from a project belonged to it.** Logseq counts dates and tags as links too, so one dated decision would pull that whole diary day into the project and show it to Claude Code | Only what you put there: the project page, pages inside it, pages listed under "Pages", and single lines elsewhere that link to it                              |
| 2   | **One page per meeting, document and investigation**                                                                                                                                              | One collapsed block each. Meetings and documents sit on two pages _inside_ the project page, because each edit makes the search index read the whole page again |
| 3   | **Decisions had no assumptions**                                                                                                                                                                  | An "Assumes" line. Search also uses it to find a newer note that may change the decision                                                                        |
| 4   | **Bringing back old ideas was dropped**                                                                                                                                                           | "Look for newer notes" in the project menu. A weekly one later                                                                                                  |
| 5   | **Tasks, notes and reusable procedures had no place**                                                                                                                                             | "Tasks" and "Notes" headings. Procedures stay on "AI skills", and a project can link to them                                                                    |
| 6   | **A new current state replaced the old one**, so "what did I believe then?" had no answer for it                                                                                                  | The new one goes on top. Older ones stay below with their dates. You can delete them                                                                            |
| 7   | **Imported records counted from the day of import.** A March meeting imported today would be missing from "what did I believe in April?"                                                          | The meeting's own date counts                                                                                                                                   |
| 8   | **"A saved decision is a confirmed decision"** stops being true once an app may write without asking                                                                                              | Saved without a card means "not confirmed" until you tick it                                                                                                    |
| 9   | **One block per speaker turn** makes hundreds of tiny blocks per meeting, and search gets worse                                                                                                   | Turns are grouped into short paragraphs that start with the time                                                                                                |
| 10  | **"Changes always show a card" was wrong.** Connected apps follow an older saved setting that no screen shows any more. The boxes you see apply only to panel chats                               | A screen for connected apps that starts at "Ask"                                                                                                                |
| 11  | **Making a whole project private** needed a special property and missed some pages                                                                                                                | `#private` on the project page covers it and the pages inside it. The code already works this way                                                               |
| 12  | **Logseq's own MCP server** in Claude Code has no privacy filter and would go around the project limit                                                                                            | The connect window tells you to remove it                                                                                                                       |

Kept: a project is a normal Logseq page with no separate database, a short brief goes with your messages, search filters
before it ranks, and the Bridge (not the model's memory) runs investigations.

## Decisions

| Decision                                          | How                                                                                                                                       |
| ------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------- |
| Claude Code sees only its own project             | Switch per project, on by default                                                                                                         |
| Connected apps can read the project's saved chats | Switch per project, on by default                                                                                                         |
| Connected apps can add, edit, delete, import      | "Ask" or "Allow" for each, "Ask" by default                                                                                               |
| "Instructions for the AI"                         | Always asks                                                                                                                               |
| No card needed                                    | Linking a chat to its project. Updating an investigation you started                                                                      |
| Privacy tags and properties                       | The AI can add `#private`. It can never remove it, change a privacy property, or move or rename something so that it becomes less private |
| Transcripts and designs                           | May go to cloud models unless marked `#private`. A mark on one block covers everything under it                                           |
| Card when you come back                           | Shows only what exists. Nothing is generated                                                                                              |
| Images from the chat                              | "Save this to the project", then a card with a short description, then it's under Designs                                                 |
| Where cards appear                                | From apps: in the panel, above the message box. From a panel chat: in that chat                                                           |
| Search in a project chat                          | Stays in the project until you widen it under Context                                                                                     |
| Notion                                            | Import its Markdown export. No live connection                                                                                            |

## How it works

### In Logseq

```
AI Projects
- [[Logseq AI]]
- [[Garden 2027]]

Logseq AI                        a normal page
- Goals
- Current state                  newest on top, with its date
- Decisions
- Open questions
- Tasks, Notes, Problems and limitations, Experiments and results, Related ideas
- Designs                        images with a description, system design text
- Pages                          links to other pages of this project
- AI conversations               one line per chat: its name from "AI chats memory", a click opens it
- Meetings                       link to the page [[Logseq AI meetings]], one block per meeting
- Documents                      link to the page [[Logseq AI documents]], the same for documents
- Investigations                 one block each
- Sub-projects                   links to other projects
- Instructions for the AI        followed like a skill
```

A new project starts with all of these headings, empty. A deleted one comes back when it is needed. You can write everything by hand. A page is a project only when "AI Projects"
links to it, so an existing page can become one without changes. The name matches "AI Memory" and "AI skills".

**What belongs to a project.** Code decides this in one place, for every reader:

1. the project page and the pages inside it;
2. pages listed under "Pages";
3. a line anywhere else that links to the project, with what is under it (a journal line, a task);
4. the same for its sub-projects, three levels deep, each once.

Links, dates and tags in the project's own text pull nothing in. A journal line that links to the project belongs to it, the
rest of that day doesn't.

**Where each kind of memory lives:**

| Kind                    | Home                                                                             |
| ----------------------- | -------------------------------------------------------------------------------- |
| Working set             | The chat itself and a running investigation. You save what matters or discard it |
| Preferences             | This project only: "Instructions for the AI". Everywhere: AI Memory              |
| Episodes                | "AI chats memory", linked from the project                                       |
| Project state           | The project page, read live each time                                            |
| Hypotheses and outcomes | "Experiments and results": each test with its result, and why it failed          |
| Reusable procedures     | "AI skills". They are text only and never switch on a tool                       |

### Decisions and time

```
- Write to the graph only through the CLI
  decided:: 2026-11-03
  - Why: the CLI checks the schema
  - Assumes: Logseq may be closed
  - Rejected: SDK only, because it needs Logseq open
  - Source: link to the message or meeting line
```

Only the first line is needed. A line in a journal counts too, if it links to the project and has `#Decision` (also
`#Question`, `#Experiment`). Other facts are optional and never guessed:

| Fact            | Meaning                                                                             |
| --------------- | ----------------------------------------------------------------------------------- |
| recorded        | The day it was written in Logseq, or the date of the meeting or document it quotes  |
| `decided`       | The day you decided it, if that was earlier                                         |
| `from`, `until` | When it applies                                                                     |
| Source          | The message or meeting line it came from                                            |
| Applies to      | Narrower than the project: "this draft"                                             |
| Replaces        | You changed your mind. The old one stays true for its own time                      |
| Corrects        | The old record was wrong. The correction is a separate line                         |
| `review`        | When to look at it again. The brief says when it is due. Works for instructions too |

One function answers three questions. Example: paused on 3 March, reopened on 10 May, and on 1 June you note that the pause
really began on 20 February.

- **Now?** Open since 10 May.
- **What did I believe on 1 April?** Paused since 3 March. Listed separately: corrected on 1 June.
- **What was true on 25 February, as known today?** Paused.

If a line was edited later, the answer says that its wording may be newer.

### In a panel chat

- **+ → Project…** has a search box, "New project…", "Use this page as a project" and "No project". The choice is a chip
  above the text box and stays with the chat. A chat without a project can get one at any time. Changing from one project
  to another starts a new chat.
- **Each message gets** a brief of at most 6,000 characters (goals, current state and its age, decisions in force, open
  questions and tasks, newest meetings and chats), your instructions, and the search filter. A session that remembers the
  brief gets it again only when it changed. The system prompt explains what a project is and how to read more of it.
- Only the project's id leaves the panel. The Bridge reads the page as that model may see it. If the model may not see the
  project at all, the message is not sent and the panel says why.
- **Browser-local models** have little room, so they get the search filter, the name, the current state and your
  instructions.
- **When you come back**, a card shows the last confirmed decision and why, the top open question or test, and one newer
  note that may change that decision. A missing part is left out. Each line opens its block. No model is used until you
  press "Check this".

```
Logseq AI
Last decision   Write to the graph only through the CLI · 3 Nov
Why             The CLI checks the schema
Next open test  Can the CLI write while Logseq is closed?
Newer note      "CLI write failed on Windows" · 2 Dec        [Check this]
```

### Saving and forgetting

- When a project chat ends, the background call that already writes its summary also suggests decisions, questions,
  results and a new state. Each suggestion shows its home: this project, or everywhere. "Use red for this draft" gives none.
- The chat's line on the project page is added by code. Chats that aren't saved today (local ones by default) get no line.
- **Forget** (a decision or a preference) removes the line itself, plus waiting suggestions and investigation findings that
  came from it. Search drops it by itself. Then it lists the copies that are left (saved chat, refused suggestions, memory
  backup), and you choose for each. Logseq keeps deleted text in its recycle bin for 30 days, and the window says so.
- **Remove project** takes it off the list, cuts off Claude Code and deletes the Bridge's records of it. Your pages stay.

### Meetings, documents and images

| You have                                     | It becomes                                                                                                                                     |
| -------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------- |
| A transcript (`.vtt`, `.srt`, `.txt`, `.md`) | One collapsed block: date, people, text in short paragraphs with times. Then, if you want, suggested decisions and tasks that quote their line |
| Notion's Markdown export, `.md`, `.pdf`      | One collapsed block per document, headings as outline. Importing again changes only what changed                                               |
| An image in the chat                         | An image under Designs with a description you see on the card                                                                                  |
| A system design                              | Text, Mermaid and images under Designs                                                                                                         |

One card per import, with the number of items and a sample. Links, tags and `@ai` inside imported text do nothing. When a
meetings page gets too long, the next import starts a second one. Models can't see images pasted into notes today, so
step 7 fixes that first.

### Investigations

A question over many notes that outlives one context window, one day and one model.

1. Code lists the notes and shows how many there are and about how many tokens. A note is a block on a page with everything
   under it. A long one counts as several. You start it, with a limit if you want.
2. Each step goes to a fresh model session with the question, the open hypotheses and the findings so far.
3. Code accepts a finding only if it quotes a line of that step word for word.
4. Progress is saved after every step, so a crash costs one step.
5. For each hypothesis (ten at most), the notes closest to it are read once more for evidence against it.
6. The result is a block under "Investigations": the question, its status, hypotheses, findings with links, the answer and what
   to look at next.

One runs at a time. An app can start one too, but only after a card. You can continue tomorrow, with another model or from
VS Code. Notes that changed are read again, and a finding whose source changed is marked and not used. What a local model
found is marked `ai-access: local-only`, so a cloud model that goes on doesn't get it. Lines with banned words are left out.
The Bridge's own file holds ids and fingerprints, no note text.

### Claude Code and other connected apps

**Project menu → Connect Claude Code…** shows one line to paste once in the terminal of that repo. It connects Claude Code to
the MCP server the Bridge already has, tied to this project and its sub-projects. You can cut it off alone.

```
claude mcp add logseq-ai --scope local -e ELECTRON_RUN_AS_NODE=1 -- <runtime> <bridge script> mcp claude-code --project <id>
```

It reads and writes only inside the project. A link to a page outside keeps its title but can't be opened. If Logseq shows
another graph, the tools say so. New tools, for panel chats and all apps:

| Tool                                                 | Does                                                                                       |
| ---------------------------------------------------- | ------------------------------------------------------------------------------------------ |
| `open_project`                                       | The brief, one part in full, or decisions as of a date. Without a project: the list        |
| `record_in_project`                                  | Saves a decision, question, experiment, result or new state. Code fills in dates and links |
| `import_to_project`                                  | Adds a meeting or document                                                                 |
| `start_investigation`, `next_notes`, `save_findings` | Start or continue an investigation                                                         |

Claude Desktop and Codex get the same tools. They aren't tied to a project, so they name one.

**Settings → Connected apps:**

|                                                       | Covers                                              | Starts at   |
| ----------------------------------------------------- | --------------------------------------------------- | ----------- |
| Add                                                   | Blocks, tasks, pages, decisions                     | Ask         |
| Edit                                                  | Text, tags, properties, move, rename, current state | Ask         |
| Delete                                                | Blocks, pages                                       | Ask         |
| Import                                                | Meetings, documents                                 | Ask         |
| "Instructions for the AI", "AI Projects", "AI skills" |                                                     | Always asks |

Even on "Allow" a card appears when a change adds a web link or web image, creates a page through a new `[[link]]`, links to
or would delete something the app can't see, or changes a tag or property for the whole graph. Images can be saved only
from the panel: an app can't pass on a picture you pasted into it.

### Privacy

- Each brief, list and count is read for the model that gets it. Hidden items are left out, also from numbers and dates.
- Banned words are checked in the brief, instructions, imports and investigation batches.
- Text from a local model reaches a cloud model only after the usual share question.
- What a local model adds to a project (decisions, tasks, blocks, images, imports) is marked for local models only, and the card
  says so. Its edits of text on the project's page always show a card, also with Auto-approve on.
  Remove `ai-access` from the block in Logseq to let cloud models read it. A file you import yourself is not marked.
- A finding is hidden from a model that may not read its source, and so are the answers and hypotheses that rest on it. This is
  checked at every read, so it follows a mark you add or remove later. Text you copied elsewhere yourself is not covered.
- Pages listed under "Pages" keep their own marks. `#private` on the project page doesn't cover them.
- The project limit stops wrong reads, not a hostile program: Claude Code can run commands on your Mac.

## Build order

Each step works alone and ends with your test. Steps 3 and 4 come early because they show soon whether the brief is good
enough for real work. No new packages.

| Step | You get                                                                                                                     | Your test in "AI Sandbox"                                                                            |
| ---- | --------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------- |
| 1    | "AI Projects", New project, picker, chip, brief, instructions and their guard                                               | Details below                                                                                        |
| 2    | What belongs to a project, search inside it, the Projects box under Context, sub-projects                                   | Two projects with the same word: each search finds only its own                                      |
| 3    | Settings → Connected apps: Add, Edit, Delete                                                                                | Claude Desktop adds a block: a card on Ask, none on Allow. It can't remove `#private` in either case |
| 4    | Connect Claude Code, project limit, `open_project`, settings per project                                                    | From VS Code: "what is this project about?" works, and a page outside it isn't found                 |
| 5    | Decisions and time, `record_in_project`, card when you come back, "Look for newer notes", Tasks and Notes as default places | Paused in March, reopened in May: ask for now and for 1 April                                        |
| 6    | Chats linked, project suggestions, saved chats for apps, Forget, Remove project                                             | "Use red for this draft" gives no suggestion. A decision does                                        |
| 7    | Models see images in notes, save an image from the chat                                                                     | Ask about a design pasted into a note. Save one and find it by its description                       |
| 8    | Import, and "Import" under Connected apps                                                                                   | Import a transcript twice: the second time changes nothing                                           |
| 9    | Investigations in the panel and from Claude Code                                                                            | Stop halfway, restart the Bridge, continue with another model: no note is read twice                 |

### Main code per step

| Step | New                                                                                                                          | Change or reuse                                                                                                                                                                                                                                                                                                                                                                                                               |
| ---- | ---------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 2    | `core/src/projects/project-members.ts` (skips lines on "AI Projects", the other AI pages and other projects' "Sub-projects") | A "pages inside this page" query in `graph-query.ts` and `graph-port.ts`, for both readers. `inSearchScope` in `search-scope.ts` (`searchPage` already filters before it cuts). In `plugin/src/engine/native-rag/`: filter in `vector-store.ts` before scoring and in `exactMatches`, and count repeats per meeting in `source-selection.ts`. `project` as its own field in the `notesSearch` event. `search-scope-picker.ts` |
| 3    |                                                                                                                              | `approval-policy.ts`, `approval-flow.ts` (apps stop using the old saved `autoApprove` and `autoApply` from `config.json`), `bridge-settings/`, `setting-updates.ts`, `settings-sections.ts`, `settings-sync.ts`. `alwaysAsk` in `move-blocks.ts`, `rename-page.ts` and `update-page.ts` becomes a rule for panel chats only                                                                                                   |
| 4    | `bridge/src/projects/`                                                                                                       | `client-connections/` (a `claude-code` entry with token, graph and project), `mcp-endpoint/`, `stdio-adapter/`, `cli/commands.ts`. The limit goes into `GraphReadCollector` and `VisibleNotes`, which every read and write already uses                                                                                                                                                                                       |
| 5    | `core/src/projects/project-decisions.ts`, `plugin/src/chat/project-card/`                                                    | `insert-blocks.ts`, `create-task.ts`, `insert-place.ts`, `property-tools.ts`                                                                                                                                                                                                                                                                                                                                                  |
| 6    |                                                                                                                              | `bridge/src/memory/chat-memory/`, `plugin/src/chat/memory-suggestions/`, `APP_HIDDEN_TOOLS` in `mcp-endpoint/`                                                                                                                                                                                                                                                                                                                |
| 7    |                                                                                                                              | `bridge/src/graph/graph-assets/`, the command list in `bridge/src/tools/logseq-cli/` (`upsert asset`, only for a file the Bridge wrote itself)                                                                                                                                                                                                                                                                                |
| 8    | `core/src/import/`                                                                                                           | `inertGraphText`, `bridge/src/pdf/`, `insert-blocks.ts` in parts of at most 50,000 characters                                                                                                                                                                                                                                                                                                                                 |
| 9    | `bridge/src/investigations/`                                                                                                 | `SeparateSession` in `bridge/src/providers/separate-session.ts`, and the read limits in `bridge/src/chats/kraken/`                                                                                                                                                                                                                                                                                                            |

### Step 1 in detail

1. **Read projects** (`core/src/contracts/projects.ts`, `core/src/projects/`): list the projects on "AI Projects" and read one
   project's headings, the way `core/src/skills/skill-page.ts` reads skills. Move its `linesOf` and `nameOf` to a shared
   file instead of copying them.
2. **Brief and instructions** (`project-brief.ts`, `project-prompt.ts`): the brief is marked as data, the instructions as
   yours. Tags inside both are made harmless, as in `skill-prompt.ts`. In step 1 the brief comes from the project page
   only. Later steps add meetings, chats and lines from elsewhere.
3. **The chat remembers its project:** `project` (a page id) in `ChatMeta`, `MessageMeta` and `QueuedTurn`, then
   `chat-request-parsers.ts`, `chat-routes.ts`, `turn-queue.ts`, `turn-records.ts` and branches.
4. **Each message** (`bridge/src/chats/turn-runner/chat-project.ts`, next to `picked-skills.ts`): read for this model, check
   banned words, refuse the message if the project is missing or hidden. The text goes in through `compose()` in
   `prompt-view.ts` and counts in `cli-budget.ts`. It is sent again only when it changed, as `AttachedContext` does.
5. **Guard:** `guardFollowedNotes` (`followed-notes-guard.ts`) covers "AI skills", "AI Projects" and "Instructions for the
   AI", including creating, moving or renaming something into them. It looks at every page, not only at listed projects,
   because a page can become a project later.
6. **Panel:** `plugin/src/chat/project-picker/` built from the parts of `skill-picker/`, and `plugin/src/app/logseq-projects.ts`
   like `logseq-skills.ts` (it writes only on your click, and handles names in the recycle bin). Wired in `plugin-app.ts`,
   `composer.ts`, `outgoing-message.ts`, `branch-chat.ts`, `chat-handoff.ts` and the browser-local chat store.
7. **The rest:** `GET projects` for the Logseq AI app, a short "Projects" part in `bridge-system-prompt.md`, and two lines
   for browser-local models.

## Verification

**Every step**

1. New tests: `bridge/test/projects.test.ts`, `plugin/test/projects.test.ts`, and a table of time cases in step 5 (paused,
   reopened, corrected, imported meeting, edited later, not confirmed).
2. `npm run verify`. Bridge tests outside the sandbox. In `plugin/`: `npm run typecheck && npm test && npm run build`, and
   `npm run test:ui` for new screens.
3. `npm run test:privacy` and `node docs/check-privacy.mjs`, with a new check for each new way notes can reach a model.
4. Version bumps, a section in `TESTING.md` with exact commands, a row in `PLAN.md`.
5. The user tests in "AI Sandbox". Ask before restarting the user's Bridge or touching the real graph.

**Your test for step 1**

1. Choose Project… in the + menu, then New project…, and type "Garden". Its page and "AI Projects" appear in Logseq.
2. Write a line under Goals and one under Open questions. In a new Garden chat ask "What is open?" The answer names your line
   without a tool step.
3. Reload Logseq, then branch the chat. The chip is there both times.
4. Add a line "Instructions for the AI" with "Answer in two sentences" under it. The next answer has two sentences.
5. Tick all Auto-approve boxes and ask the AI to change that instruction. A card still appears.
6. Add `#private` to the Garden page. A cloud model gets nothing and the panel says why. A local model works.
7. Open another graph. The chip is inactive and nothing about Garden is sent.

## To check while building

Step 1 was tried on a live graph in the panel. For the later steps only the Logseq CLI calls were tried, on a test graph. No
step of an investigation has run with a real model yet. What each point turned out to be:

- **Step 1, checked:** Logseq turns "A/B" into a page "B" inside "A" and drops "#", so names with `/`, `#`, `[` or `]` are
  refused. A name in the recycle bin gives the deleted page back, so that is refused too.
- **Step 2:** the Bridge needs about 1.2 seconds per message to read a project, five Logseq CLI calls in a row. Finding the
  members adds more, so run the calls that don't depend on each other at the same time.
- **Steps 5 to 8:** lines with links must not be written with `insertBatchBlock`. It stores a link to no page.
  `insertBlock` and `appendBlockInPage` link correctly.
- **Step 4:** the VS Code extension uses a server added with that command. Codex's VS Code extension and ChatGPT desktop use
  the same settings as Codex. Whether normal ChatGPT chats can connect is unknown.
- **Step 5, checked:** a block link in a "Replaces" line counts as a link in Logseq.
- **Step 7, checked:** `upsert asset` works while the graph is open in Logseq.
- **Step 8, checked:** the CLI refuses a page inside a page, so meetings and documents are normal pages with a link. Still open:
  how long the index takes for a page of about 6,000 blocks.
- **Step 9:** which models keep to the answer format. Small local ones may not.

## Later

Not in these nine steps: a weekly review in the background, parameters and versions for skills,
`/logseq-ai:…` commands and `@` in Claude Code, saving an image file from a repo, `@ai` on project pages, live Notion.
