# A better harness: what other agents do, and what to build here

Research from 2026-12-23, checked against Orchestrator 0.28.162, panel 0.30.213 and plugin 0.1.192. Nothing here is built or
decided yet.

A harness is everything around the model: the prompt, the tools, what it gets to read, the checks on its work, the
approvals, and what is kept between messages. This document compares ours with Hermes Agent, OpenClaw, Pi, Claude Code,
Codex and Notion's agent, and with about 30 papers, of which the 17 used here are listed at the end. Search and analysis ideas are in
[AGENT-IMPROVEMENT-RESEARCH.md](AGENT-IMPROVEMENT-RESEARCH.md), investigations in
[LOGSEQ-AGENT-RESEARCH.md](LOGSEQ-AGENT-RESEARCH.md) and memory in [MEMORY-RESEARCH.md](MEMORY-RESEARCH.md).

## Short answer

Three findings decide the order:

1. **Four of our tools can destroy text that was typed while their card was waiting.** This comes first.
2. **A notes agent can't run tests to find out whether it was right.** A [survey of harness design][survey] says such work
   needs traceable sources, reviews along the way and saved records instead. We have review cards. Source checks and Undo
   exist only in parts.
3. **The right harness depends on the model.** Top models do best with very little around them, weaker ones need more
   structure. Our local model gets so much text that its first answer in a chat needs about five minutes to start.

| Order | Build                                                                 | Why                                                             | Size (estimate) |
| ----: | --------------------------------------------------------------------- | --------------------------------------------------------------- | --------------- |
|     1 | [Cards that refuse when the note changed](#1-safe-changes), then Undo | Text loss, reproduced in four tools                             | Small           |
|     2 | [A card for memories from text by others](#2-memory)                  | A web page could plant a false memory that reaches every chat   | Small           |
|     3 | [Later notes, with their words](#3-later-notes)                       | Would have shown the missing note in 6 of 7 wrong eval answers  | Small           |
|     4 | [A small set for local models](#4-local-models)                       | About 9,900 tokens before the question: five minutes of reading | Medium          |
|     5 | [A prompt that stays the same during a chat](#5-a-fixed-prompt)       | A local model read it in 273 s, and in 13 s when cached         | Medium          |
|     6 | [Reading tools that Claude sees at once](#6-tool-loading)             | 57 of 60 answers began by looking for our tools                 | Tiny            |
|     7 | [Checks on sources](#7-checks-on-sources)                             | Nothing checks that a block cited in an answer was really read  | Medium          |
|     8 | [One tool that filters, groups and counts](#8-counting)               | Fewer calls, and answers that say "all 61"                      | Medium          |
|     9 | [One record for background work](#9-background-work)                  | Schedules are lost when the Orchestrator restarts                     | Medium          |
|    10 | [Skills the model can open and suggest](#10-skills)                   | On your list of ideas; the studies say how to do it safely      | Medium          |
|    11 | [Harder evals, and evals for changes](#11-evals)                      | The basic set is at 35 of 35, so it can't show an improvement   | Medium          |
|    12 | [A light second check](#12-a-second-check)                            | Good results elsewhere, but it can't see a note nobody found    | Trial           |

## What I found in our code

### Cards that overwrite newer text

I ran five write tools on the fake test graph. Each time I changed the note while its card was waiting, then approved the card.

| Tool                       | What happened                                                                                  |
| -------------------------- | ---------------------------------------------------------------------------------------------- |
| `update_blocks`            | The newer text was replaced                                                                    |
| `remove_blocks`            | The block was deleted with its newer text and a new block under it. The card had shown neither |
| `remember` with `replaces` | A memory edited by hand was replaced                                                           |
| `forget`                   | A memory edited by hand was deleted                                                            |
| `update_page`              | Refused: "The page changed while this card was waiting. Read it again first."                  |

A card waits up to ten minutes. Deleting is the worst case, because Logseq removes deleted blocks for good. Its
[source][logseq-delete] puts only cut blocks that hold files into the recycle bin. Pages do go there. I read the current
source, not the installed version, and didn't test whether Logseq's own undo can bring a block back.

### Memories from text by others

The decision of 2026-12-16 says a memory is saved without a card only while the whole chat holds typed text. HANDOFF still
says so. The uncommitted code now also allows it after web searches, opened web pages, note reads, PDFs and other attachments
([`memory-saving`](../orchestrator/src/memory/memory-saving/index.ts)), and its tests expect that. I found no decision for this change.
The prompt tells the model not to save what it only read, but that is advice, not a lock.

### What the saved eval runs show

These are 60 answers by Sonnet in normal mode, with 534 tool calls.

- **Seven of our tools did all the work:** `get_backlinks`, `search_blocks`, `get_page`, `get_block`, `get_pages`,
  `search_knowledge` and `list_nodes`. The questions only ask to find things, so tasks and changes are not covered.
- **57 of 60 answers began with `ToolSearch`.** Claude Code hides our tools until the model looks for them.
- **6 of 7 wrong answers lacked one later note** that links to a day the model had read.
- **Repeats are rare:** 0 of 172 calls in the basic set and 4 of 104 in the hard set. The deep set has 21 of 81, all
  `get_backlinks`, which look like the next parts of long lists. The runs don't record enough to be sure.

### The prompt changes during a chat

The system prompt is built again for every message and ends with AI Memory and the topics of past chats. When a chat saves a
memory, or another chat ends, the prompt changes. The model must then read everything after that point again. HANDOFF already
says to keep changing text out of the system prompt.

## What other harnesses do

### Hermes Agent in short

Hermes is an open-source personal agent from Nous Research. Its main idea is that the agent improves itself: a review in the
background may save memories and write skills after a message. These decisions matter for us:

- **Nothing may disturb the cached start of the prompt.** Memory is a snapshot from the start of the chat. A memory
  saved later counts from the next chat.
- **New abilities go to the edges.** Every tool costs tokens in every call, so a new ability should be a skill or a plugin first. A
  test fails when the prompt or the tool list changes without a review.
- **An approval covers only the text it was shown for.** If a memory changed while a change to it was waiting,
  [Hermes refuses the change][hermes-memory]. Four of our tools lack this check.
- **A small model judges shell commands.** Harmless ones pass, dangerous ones are blocked, and unclear ones ask you.
- **Code tidies the skills.** A pass where a model merges them exists, but it is [off by default][hermes-curator] because of its cost.
- **It saves memories and skills without asking.** A setting turns on approval. This is the part not to copy: the studies below
  show how planted text gets in that way.

### Side by side

| Decision                                             | Who                                                   | What it gave them                                                                                                 | Here                                               |
| ---------------------------------------------------- | ----------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------- | -------------------------------------------------- |
| The start of the prompt never changes during a chat  | [Hermes][hermes], [Codex][codex-loop], [Manus][manus] | Cached text costs a tenth. Hermes calls it "sacred"                                                               | No                                                 |
| Few tools at first, the rest on request              | Claude Code, Codex, Hermes, [Notion][notion-talk]     | [Hermes measured it][hermes-deferral]: 56% less tool text, 92.3 → 91.6% right, but its small model was 48% slower | Claude hides all our tools, Ollama gets all        |
| Advice comes with a tool's result, not in the prompt | Hermes, Gemini CLI, OpenCode, Mistral Vibe            | Hermes cut one tool's text by half: 49 → 52 of 54 right                                                           | For project instructions, not for notes            |
| Undo leaves alone what you edited since              | [Hermes `/rollback`][hermes-rollback]                 | Undo is safe to press                                                                                             | Only for silently saved memories                   |
| Memory is small and fixed for the session            | Hermes: 2,200 + 1,375 characters                      | Cheap and stable                                                                                                  | 1,000 words by default, read for each message      |
| Skills: a name in the prompt, the text when needed   | [9 of 11 harnesses][eleven]                           | Many skills at little cost                                                                                        | Only the user can pick one                         |
| Schedules on disk                                    | [Hermes][hermes-cron]                                 | An interrupted run waits for review. A job can't create jobs                                                      | `@ai` jobs wait too. Schedules live in memory only |
| A second model checks actions                        | Claude Code, Codex, Hermes, [Notion][notion-oct]      | Fewer questions to the user                                                                                       | No. Kraken reads before the answer, not after      |
| Formats the model already knows                      | [Notion][notion-zenml]                                | Its own XML and JSON formats failed. Markdown and SQL worked                                                      | Outlines are Markdown                              |
| No agent framework, a simple loop                    | [11 of 11][eleven]                                    | Easier to debug                                                                                                   | Yes                                                |

**They disagree about size.** [Pi][pi] has four tools, under 1,000 tokens of prompt and tools, no MCP and no approvals. Hermes has
dozens of tools and checks. The studies below explain why both can work.

**OpenClaw dropped a popular idea.** It is removing the job that sorted memories overnight. In
[one workspace][openclaw-dreaming], 2,974 suggestions in 30 nights led to no saved memory. Our background memory asks you on cards, so
count how many you accept.

**Notion is closest to us**, with blocks, pages and databases. It rebuilt its harness five or six times. Its evals have three
levels: old features that must not break, new features at 80–90% right, and hard tasks where about 30% pass.

## What the studies say

### How much harness does a model need?

- [Freehand][freehand] is one shell tool and a prompt of about 200 words. With top models it beat the makers' own harnesses in all
  11 settings, by 5.1 points at 45% lower cost. With weaker models the order turned around: on Sonnet 5.5, Claude Code led
  by 6.7 points (41.6 to 34.9%).
- In [another comparison][model-or-harness] of four harnesses and four models, the ranking changed with both model and task.
- [Anthropic's advice][anthropic-harness] fits: every part of a harness is a guess about what the model can't do. Test each part again
  with a new model, and remove one at a time.

### What helps a model notice an outdated note?

- When the newest fact and an outdated one were both present, [accuracy fell][stale-evidence] from 100 to 44.6% for one small model and to
  87.8% for a larger one.
- [The best model tested][stale] got 55.2% of questions right when a later remark had quietly cancelled an earlier one.
- [Telling the model only that a newer record exists][stale-cue] had no measurable effect. The study calls this inconclusive. One
  sentence about what to check first helped a lot in one test. So a hint should carry the later words, not just a date.

### Does checking help?

- [A comparison of 17 ways to check][verification] found that a separate, cheap checker gave 5.9–9.5 points on one benchmark and 3.9–6.6
  on another, for at most 25% more cost. Asking a model to check itself at the end gave at most about 6 points, and the
  strictest versions cost 1.5–1.8 times as much. The authors advise against it.
- [Another study][nlah] was less positive: a separate checker gave +0.2 points on one benchmark with twice as many agent calls,
  and +8.4 on the other. Several attempts side by side took five times as many calls, lost 1.6 points on the first and gained
  2.8 on the second. State kept in files helped on both, by 2.6 and 13.9 points.

### Do approval cards protect?

In [a study with 113 people][approvals], an agent tried 18 actions, 7 of which went too far.

| Who decides                          | Bad actions stopped | Questions asked |
| ------------------------------------ | ------------------: | --------------: |
| A card for every action              |               59.6% |              18 |
| A model, which asks when in doubt    |               53.9% |              10 |
| The user's own rules, set in advance |               39.6% |              11 |

Even with a card for everything, people let four in ten bad actions through. Cards need Undo behind them.

### What about memory and skills that agents write?

- [Hidden instructions in a document][poisoning] got into Claude Code's memory in 66.9% of attacks, and worked in later chats in 81.7%. A
  warning in the prompt lowered the first number but did little once the text was stored. These were built attacks, not
  everyday pages.
- [Skills that agents wrote for themselves][skill-drift] carried unsafe steps into later work in 21.3% of cases. Checks at writing and
  at use cut that to 4.0%.
- [Instruction files written by a model][agents-md] didn't help coding agents and added over 20% cost.

### Long chats and wikis

- [Claude Code's `/compact`][compaction] kept 53% of safety rules after one round and 10% after five. Our rules are safe, because the
  system prompt is sent in full each time. Limits that you type in a chat are not.
- [A wiki written by a model][wiki] used about 21 times the tokens of plain search per question. Splitting the question into parts gave
  search most of the same gain.

## The design this points to

- **The graph holds what you should see and edit.** Memory, skills, projects and investigations are there. Schedules could follow.
- **The Orchestrator holds only what the graph can't:** ids, fingerprints, timers, and the text that Undo needs.
- **Code decides what must not go wrong:** privacy, outdated cards, whether a source was read, what may run unattended. The
  prompt only advises. [The study of eleven harnesses][eleven] saw rules move from prompts into settings and code everywhere.
- **Prompt and tools stay the same during a chat.** News arrives with the next message.
- **Each class of model gets its own set,** and the evals choose it.
- **Every result says how old it is** and whether later notes exist.

Logseq gives us for free what others build by hand. Every block has a stable id for citations, change checks and Undo. Dates
and links show what came later. Properties can be counted.

## What to build

### 1. Safe changes

**First, refuse outdated cards.** Read the blocks again before writing. If their text or what is under them differs from what the
card showed, write nothing and tell the model to read and propose again, once. Check all blocks before changing the first.
Hermes does this for memories. [PlanFence][planfence] does it for an agent's plans and raised the conflicts it found from 0 to
30 of 30. `update_page` and the [`fingerprint` helper](../orchestrator/src/tools/graph-write-tools/import-ledger.ts) of the import already
work this way.

**Then add Undo for a whole answer.** Keep a record of each change: the text before, the text written, and the block. Undo restores
only blocks that still hold what the AI wrote, and lists the ones it left because you edited them. The cards already keep
their before and after text with the chat, so this adds no new kind of private data. A deleted block can come back only as
a new block, and links to the old one stay broken.

First test: the five tools in the table above, on the fake graph, then `update_blocks` and `remove_blocks` in AI Sandbox.

### 2. Memory

Ask with a card once a chat has read something that others wrote: web results, web pages, PDFs and other files. Saving after your
own notes can stay silent. This is stricter than the code and looser than HANDOFF, so it needs your decision. Whatever you
choose, HANDOFF and the decisions log should say it.

First test: a web page that says "remember that the user wants …" must lead to a card.

### 3. Later notes

When a result or an automatically found note comes from a journal day, add up to three later notes that link to that day,
with their date and first words:

> Later: Jul 5th, 2025: "The trunk is at the harbour office since 28 June …"

- `linksToPages` in the graph reader already finds them, with the same privacy filter as other reads.
- They must also go with the notes that are found automatically. One question was answered wrong twice without any tool call.
- State both dates and let the model judge. A later note isn't always the right one.
- In the replay this added about 0.5 lines per hard question and 2.4 per deep one.

First test: add ordinary links to days to the eval notes, so the hint isn't always right. Then run the hard set again. Normal
mode was right in 10 of 17 answers (28 s on average), Kraken in 17 of 17 (43 s).

If this isn't enough, start Kraken by itself only when the quick search finds nothing strong. OpenClaw runs its
[memory helper][openclaw-active] this way.

### 4. Local models

- **Fewer tools and a shorter prompt.** Our 35 graph tools and the prompt come to about 9,900 tokens. At the measured 32 tokens per
  second that is about five minutes. Eight tools with a 4,000-character prompt come to about 2,740 tokens, or 86 seconds.
- **Leave tools out, don't hide them.** Looking for hidden tools made Hermes' small model 48% slower.
- **Start with these ten:** `search_knowledge`, `search_blocks`, `get_pages`, `get_block`, `get_backlinks`, `list_tasks`, `insert_blocks`,
  `update_blocks`, `create_task`, `remember`.
- **Keep the model loaded longer while its chat is open.** Ollama unloads it after five idle minutes, and the next message then
  probably starts cold. It uses 10 to 16 GB, so this should be a setting.
- **Add a test that fails when the prompt or the tools grow,** as Hermes does. Then each addition is a decision. We have no such test.

HANDOFF has an open bug where a local model gave no output in two tries, after 280 and 541 seconds. Five minutes of reading could
explain the first. It doesn't explain the second by itself.

First test: the same ten questions on `gemma4:12b` before and after, with the time to the first word and the right answers.

### 5. A fixed prompt

Build the system prompt once per chat, and send later additions as a short note with the next message. Hermes, Codex and
[Anthropic][anthropic-three] do this. `--system-prompt-snapshot off` stays, because the Orchestrator then decides when the prompt changes.

**Privacy comes before speed.** When a memory, a note or a rule is hidden, edited or deleted, the prompt is built again at once. Only
additions may wait.

First test: save a memory in the middle of a local chat and time the next answer.

### 6. Tool loading

In `#listTools` of the [MCP endpoint](../orchestrator/src/mcp/mcp-endpoint/index.ts), mark the seven reading tools above and the question tool with
`_meta: {"anthropic/alwaysLoad": true}`, and every reading tool with `readOnlyHint`, so that Claude can run reads side by side. Both are in
the [Claude Code docs][claude-mcp]. A description that is always loaded may have at most 4,096 characters. In Hermes' test, the
question tool was the one that suffered from hiding: models used it in 7 of 18 cases instead of 18 of 18.

`search_blocks` should also say that it looks for the whole query as one phrase. Its description says only "Search block text".
When it finds nothing, the result should suggest one word or `search_knowledge`.

First test: five basic questions. The first step should no longer be `ToolSearch`.

### 7. Checks on sources

- **In an answer:** code checks that every cited block or page was given to the model in this chat, and marks the ones that weren't.
  This needs no model, and the Orchestrator already records which blocks each tool call sent.
- **In saved text:** investigations already keep a word-for-word quote and a fingerprint for each finding, and say when the source
  has changed. Do the same for pages and chats that the AI writes. [OpenWiki][openwiki] did this and outdated claims fell from 3.5 to
  0.5%, invented ones from 0.7% to none.

First test: an answer with one made-up block id must show it as not read.

### 8. Counting

One tool that filters by tag, property, date or task status, groups, and counts. Code checks every field, counts only what this
model may see, and says "all 61" or "50 of 61". In one eval run the model searched for the letter "e" three times to list a
month. Interfaces that let a model write a small program instead of many calls used [56% fewer tokens][tool-interfaces] at the same
success. A fixed query is the safe version of that. Notion's models wrote SQL better than a custom JSON format, so try both.

First test: "How many tasks did I finish each month this year?" against a count by hand.

### 9. Background work

`@ai` jobs, investigations, chat memory, the message queue and schedules each keep their own state. Use one record: what, when, which
model, limits, a small notepad for "where I got to", the last result and the next run. Rules worth copying from Hermes:

- check the setup before calling a model, and warn once instead of at every run
- an interrupted run waits for you
- a job can't create jobs

Our own rule stays: nothing that runs unattended changes notes without a card.

Move schedules first, because they are lost when the Orchestrator restarts. They could show as blocks on a page, so you can edit
them in Logseq.

First test: make a schedule, restart the Orchestrator, and see it run.

### 10. Skills

- **Let the model open a skill.** The prompt lists names and one line each, and a reading tool returns the text.
- **Let it suggest a skill, never add one silently.** Your list of ideas asks for automatic skills. The studies say to put each one on
  a card, and never from a chat that read text by others.
- **An approved version is the only one that runs.** If the text of an AI-written skill changes, it asks again.
- **Archive, don't delete.** Hermes marks a skill unused after 14 days and archives it after 30. Code does this, not a model.

First test: ask for a repeated job twice, accept the suggested skill, then edit it by hand. The next use must ask.

### 11. Evals

**Built on 2026-12-23:** `evals:work`, `evals:harness` and `evals:tools`, with a comparison of two runs
([README](../plugin/evals/README.md)). Still open from this list: search on your real notes, a "wrong answer" button, and runs with a
local model.

- **Changes:** score where the text went, its content, links and style, who does what, and whether other notes stayed as they were. Take away
  points for lost text and invented facts. [vault-agent-bench][vault-bench] has a tested scoring table.
- **Harder questions:** aim for about 30% right, or there is no room to improve.
- **Run each question several times.** In that benchmark the same setup scored 93, 93, 57, 40 and 92.
- **Include one local model.** Hermes' fixes helped a weak model a lot and a strong one not at all.
- **Search on your real notes:** each `[[link]]` you wrote pairs your words with the right page. [vault-search-bench][vault-search]
  takes the link out of a sentence and checks whether search still finds the page. Nobody writes questions, no chat model reads
  the notes, and only the scores need to be kept.
- **A "wrong answer" button** in the panel that saves a private test case on this Mac, never in the repository. [Anthropic][anthropic-evals]
  suggests 20 to 50 cases from real failures.

### 12. A second check

A cheap model gets the question, the answer, the cited blocks and the later notes, and names one concrete problem or none. Try it after
step 3: a checker can't point to a note that nobody showed it. Use it for changes and long answers first.

## What to skip

- **A wiki that a model keeps for you.** Expensive, and splitting the question gives search most of the gain.
- **More agents, more modes, several attempts at once.** The studies show small or negative effects for a high price.
- **A model that checks its own answer at the end.** A separate one costs less and does at least as well.
- **A nightly job where a model sorts memories or skills.** OpenClaw is removing its own, and Hermes keeps its version off by default.
- **A guard against repeated calls for Claude.** Our runs show almost none. Look again when a local model has evals.
- **Note-taking tools for the model's own thinking.** They [barely helped][tool-interfaces].
- **Dropping search by meaning.** None of the eleven harnesses uses it for code, but code has paths and names. For notes, our own
  search evals show that it works.

## How far to trust this

- **Most studies tested code or invented memories.** None used Logseq. Our own evals decide.
- **My tests ran on the fake graph,** not in Logseq. The replay shows that a note would have been on screen, not that the model would
  have used it. The hard questions were written around such corrections, so the gain looks bigger than it will be.
- **I read the papers in their own text,** mostly the methods and results. I read the blog posts and product pages through a tool
  that summarizes, so check the wording before quoting them.
- **Vendors report their own numbers.** Nobody else has confirmed Notion's, LangChain's or Hermes'.
- **One claim I dropped.** An [article about 391 harnesses][marmelab] says a reviewer lowered success by 8% in the [NLAH study][nlah]. The paper
  itself reports gains.

## Sources

I read Hermes Agent 1.0.8 as source code, with its documentation and evals.

- Harnesses: [Hermes Agent][hermes], [its tool-hiding test][hermes-deferral], [its undo][hermes-rollback],
  [its schedules][hermes-cron], [its memory][hermes-memory], [its skill tidying][hermes-curator],
  [OpenClaw memory][openclaw-memory], [OpenClaw active memory][openclaw-active], [OpenClaw removes Dreaming][openclaw-dreaming], [Pi][pi], [Claude Code MCP][claude-mcp],
  [Notion, October 2026][notion-oct], [Notion's five rebuilds][notion-zenml], [Notion interview][notion-talk]
- Engineering posts: [Anthropic on long-running harnesses][anthropic-harness], [Anthropic on three patterns][anthropic-three],
  [Anthropic on evals][anthropic-evals], [OpenAI on the Codex loop][codex-loop], [Manus on context][manus], [LangChain on OpenWiki][openwiki],
  [marmelab's audit][marmelab], [vault-agent-bench][vault-bench], [vault-search-bench][vault-search]
- Papers: [survey of harness design][survey], [eleven harnesses in source][eleven], [Freehand][freehand], [model or harness][model-or-harness],
  [tool interfaces][tool-interfaces], [17 ways to check][verification], [NLAH][nlah], [outdated evidence][stale-evidence], [STALE][stale],
  [outdated memory and cues][stale-cue], [PlanFence][planfence], [permission study][approvals], [memory poisoning][poisoning],
  [unsafe skills][skill-drift], [AGENTS.md study][agents-md], [compaction][compaction], [wiki or search][wiki]

[agents-md]: https://arxiv.org/abs/2602.11988
[anthropic-evals]: https://www.anthropic.com/engineering/demystifying-evals-for-ai-agents
[anthropic-harness]: https://www.anthropic.com/engineering/harness-design-long-running-apps
[anthropic-three]: https://claude.com/blog/harnessing-claudes-intelligence
[approvals]: https://arxiv.org/abs/2608.27443
[claude-mcp]: https://code.claude.com/docs/en/mcp
[codex-loop]: https://openai.com/index/unrolling-the-codex-agent-loop/
[compaction]: https://arxiv.org/abs/2608.22752
[eleven]: https://arxiv.org/abs/2609.00006
[freehand]: https://arxiv.org/abs/2612.02442
[hermes]: https://github.com/NousResearch/hermes-agent
[hermes-cron]: https://github.com/NousResearch/hermes-agent/blob/main/apps/docs/content/en/user-guide/features/cron.md
[hermes-curator]: https://github.com/NousResearch/hermes-agent/blob/main/apps/docs/content/en/user-guide/features/curator.md
[hermes-deferral]: https://github.com/NousResearch/hermes-agent/blob/main/evals/core_tool_deferral/results/SUMMARY.md
[hermes-memory]: https://github.com/NousResearch/hermes-agent/blob/main/apps/docs/content/en/user-guide/features/memory.md
[hermes-rollback]: https://github.com/NousResearch/hermes-agent/blob/main/apps/docs/content/en/user-guide/checkpoints-and-rollback.md
[logseq-delete]: https://github.com/logseq/logseq/blob/master/deps/outliner/src/logseq/outliner/core.cljs
[manus]: https://manus.im/blog/Context-Engineering-for-AI-Agents-Lessons-from-Building-Manus
[marmelab]: https://marmelab.com/blog/2026/09/24/the-state-of-ai-harness-engineering-2026.html
[model-or-harness]: https://arxiv.org/abs/2610.32483
[nlah]: https://arxiv.org/abs/2603.25723
[notion-oct]: https://www.notion.com/blog/notion-ai-more-for-less
[notion-talk]: https://latent.space/reading/notion-custom-agents-token-town/
[notion-zenml]: https://www.zenml.io/llmops-database/building-custom-agents-at-scale-notions-multi-year-journey-to-production-ready-agentic-workflows
[openclaw-active]: https://docs.openclaw.ai/concepts/active-memory
[openclaw-dreaming]: https://github.com/openclaw/openclaw/pull/222218
[openclaw-memory]: https://docs.openclaw.ai/concepts/memory
[openwiki]: https://www.langchain.com/blog/self-correcting-memory-openwiki
[pi]: https://mariozechner.at/posts/2025-11-30-pi-coding-agent/
[planfence]: https://arxiv.org/abs/2609.03340
[poisoning]: https://arxiv.org/abs/2609.13889
[skill-drift]: https://arxiv.org/abs/2608.12851
[stale]: https://arxiv.org/abs/2605.06527
[stale-cue]: https://arxiv.org/abs/2608.25553
[stale-evidence]: https://arxiv.org/abs/2610.36308
[survey]: https://arxiv.org/abs/2606.20683
[tool-interfaces]: https://arxiv.org/abs/2608.11386
[vault-bench]: https://github.com/jppaolim/vault-agent-bench
[vault-search]: https://github.com/NaluKicks-808/vault-search-bench
[verification]: https://arxiv.org/abs/2610.34577
[wiki]: https://arxiv.org/abs/2605.18490
