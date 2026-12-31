# An agent that works in your notes: what to add next

Research from 2026-12-23, checked against Logseq 2.0.4, Orchestrator 0.28.162, panel 0.30.213 and plugin 0.1.192.

**Built on 2026-12-24 (Orchestrator 0.28.166):** steps 1 and 2, step 3 as [Jobs](HANDOFF.md) with a window of its own, plans as Logseq
tasks, and the fix for comments on private blocks. The rest is not decided.

This document asks what Logseq can do for the agent, and which new abilities follow from that. It adds to
[HARNESS-RESEARCH.md](HARNESS-RESEARCH.md) (the prompt, tools and checks), [LOGSEQ-AGENT-RESEARCH.md](LOGSEQ-AGENT-RESEARCH.md)
(investigations) and [AGENT-IMPROVEMENT-RESEARCH.md](AGENT-IMPROVEMENT-RESEARCH.md) (idea dialog). "Harness step 9" means step 9
of the first one.

## Short answer

**Let Logseq carry the agent's work.** Jobs, schedules and progress now live in the Orchestrator, and you see them only through the panel.
Logseq already has tasks with dates, comments, a history of changes, live queries, and a check that refuses outdated
changes. Our code uses none of them for this. I tested them, and all of them can be used from outside the app.

Logseq's developers went the same way: since 18 December their own [bot][bot-scheduled] keeps its jobs as ordinary tasks. Copy
that idea, but don't run the bot. It has full access to the disk and never asks.

| Order | Build                                                                         | What you would notice                                                           | Based on           | Size (estimate) | Harness step |
| ----: | ----------------------------------------------------------------------------- | ------------------------------------------------------------------------------- | ------------------ | --------------- | ------------ |
|     1 | [Changes that can't overwrite you](#1-changes-that-cant-overwrite-you), Undo  | Your newer text always wins. 200 edits take a second, not half a minute         | Measured           | Medium          | 1, new way   |
|     2 | [Search for each word](#2-search-for-each-word)                               | The right note is in the top five for 57% of test questions. Today: 12%         | Measured           | Small           | New          |
|     3 | [Tasks for the AI](#3-tasks-for-the-ai)                                       | Assign a task, give it a date, let it repeat. It survives a restart             | Parts tested       | Large           | 9            |
|     4 | [Answers that know they are outdated](#4-answers-that-know-they-are-outdated) | "2 sources changed since 3 December. Refresh?"                                  | Measured           | Small           | 3 is related |
|     5 | [Objections as comments](#5-objections-as-comments)                           | The AI argues under your note and leaves your text alone                        | Tested             | Small           | New          |
|     6 | [A history tool](#6-a-history-tool)                                           | "When did this stall, and how often did I move it?"                             | Tested             | Small           | New          |
|     7 | [A plan before large changes](#7-a-plan-before-large-changes)                 | You correct one plan, then approve one card                                     | Studies            | Medium          | New          |
|     8 | [Skills the model can open](#8-skills-the-model-can-open)                     | "Prepare my meeting" works without picking a skill                              | Studies            | Medium          | 10           |
|     9 | [Dashboards on request](#9-dashboards-on-request)                             | A table in your notes that updates itself and costs no tokens                   | Parts tested       | Medium          | New          |
|    10 | [Night work with the local model](#10-night-work-with-the-local-model)        | Private notes may be used, it is free, and its slowness doesn't matter at night | Studies, not tried | Small, after 3  | New          |

You can try the [nine skills](#skills-to-paste) at the end today, without any new code.

**Fix this first:** a comment that you write on several blocks at once is shown to cloud models, even if one of the blocks is
private. [Details below](#a-comment-that-the-privacy-rules-miss).

**One order for this list and the harness list:**

1. The privacy of comments (new, small)
2. Changes that can't overwrite you (step 1 here, replaces harness step 1)
3. A card for memories from text by others (harness step 2)
4. Search for each word (step 2 here), later notes and tool loading (harness steps 3 and 6). All three are small and improve answers
5. Tasks for the AI (step 3 here, includes harness step 9)
6. Outdated answers, objections and history (steps 4 to 6 here), each useful alone
7. A small set for local models (harness step 4), then night work (step 10 here)
8. Plans, skills and dashboards (steps 7 to 9 here, includes harness step 10)

## What Logseq already has for an agent

I tried each of these on Logseq 2.0.4, from outside the app.

| An agent needs                   | Logseq has                                   | What I saw                                                                                            |
| -------------------------------- | -------------------------------------------- | ----------------------------------------------------------------------------------------------------- |
| A to-do list that survives       | Tasks with Assignee, Scheduled and Repeat    | Done on a weekly task moved its date by exactly 7 days and set it back to Todo                        |
| To notice changes                | A live stream of every change                | An edit in Logseq arrived after 37 ms. The panel can be closed                                        |
| To change notes safely           | A guard: "only if the text is still this"    | [Measured below](#changes)                                                                            |
| A place to talk about a note     | Comments under a block, without a login      | One written from outside showed up at once. 2.0.4 shows its time, not its author                      |
| A sign that says "seen"          | Reactions such as 👀                         | Works                                                                                                 |
| To know who wrote what           | A hidden "Node created by" field             | Works, and `graph validate` finds no errors                                                           |
| To know what changed             | A history of Status and Priority, with times | Records changes made through the CLI too. Scheduled, Deadline and your own fields need it switched on |
| Lists that are exact and current | Queries shown as a table, list or gallery    | A grouped table could be made from outside                                                            |
| Fast word search                 | Its own search index                         | [Measured below](#word-search)                                                                        |
| A way back                       | A backup of the whole graph                  | 0.14 s on a small graph                                                                               |

The plugin can also draw its own card inside a note, or a strip under a block. Both worked, but Logseq calls that interface
unstable, and the native app it is developing gives plugins no access to the page. **Tasks, comments and fields outlive that change.
Drawings in the page don't.** So keep the state in Logseq and use drawings only as decoration.

### What to add where

No new program, package or model is needed.

| Where        | Add                                                                                                         |
| ------------ | ----------------------------------------------------------------------------------------------------------- |
| Your graph   | A page "AI": the assignee, its list of jobs and a log of runs. History for Scheduled and Deadline           |
| Plugin       | "Give to the AI" and "Challenge this" in the block menu, Undo under an answer, "which note has the cursor?" |
| Orchestrator | A writer with guards, a listener for the live stream, a runner for jobs, word search, a history reader      |
| Shared core  | Ranking, the rules for jobs, and privacy for comments and history                                           |

## What I measured

### Changes

A guarded change says: write this, but only if the note still holds the text that the card showed. I tested it on the Demo graph
with Logseq open, and in larger numbers on throwaway graphs.

| Situation                                                                  | Result                                                                |
| -------------------------------------------------------------------------- | --------------------------------------------------------------------- |
| The note is as the card showed it                                          | Written in 19 ms, visible in Logseq at once                           |
| You edited the note, changed its status or moved it                        | Refused. Yours stays                                                  |
| One of 200 notes was edited                                                | Nothing from the batch is written                                     |
| 200 edits in one batch                                                     | 0.8 s in a small graph, 1.0 s with 74,000 notes                       |
| The same through the CLI, as today                                         | 172 ms each, so about 34 s, and it can stop halfway                   |
| Your cursor is in another note on the page                                 | Nothing is lost                                                       |
| **Your cursor is in this note, and you typed less than half a second ago** | **Written. The words you just typed are lost, in spite of the guard** |

The last row needs a second rule. Logseq saved typed text after about half a second. Until then only the edit box holds it, and no
check can see it. So don't write into the note that has the cursor. The browser engine already waits like this for `@ai`.

**Logseq's own Undo is not enough for "undo this answer":**

- It brought back all texts and a deleted block, but left 50 of 50 status changes in place.
- Links to the deleted block in other notes stayed plain text.
- A batch of several steps without a label isn't recorded at all. Undo then took back an older change instead.

### Word search

`search_blocks` looks for the whole query as one phrase. I compared four ways with the invented eval notes in Demo. The first
column says how often a right note came first, the others how many of the wanted notes were found.

| Method                                     | English, first | English, top five | English, top ten | Ukrainian, top five | Chinese, top five |
| ------------------------------------------ | -------------: | ----------------: | ---------------: | ------------------: | ----------------: |
| Whole phrase (today)                       |            10% |               12% |              12% |                  3% |                9% |
| Logseq's own search, all words at once     |            21% |               22% |              23% |                  3% |               11% |
| Only the rarest word                       |            28% |               41% |              43% |                 40% |               13% |
| **Each word apart, rare words count more** |        **42%** |           **57%** |          **64%** |             **43%** |           **13%** |

These are 290 English, 30 Ukrainian and 54 Chinese questions. Even with two words the top five rose from 10 to 50%. Asking Logseq's index
once per word gave the same quality as reading every note.

On a throwaway graph with 70,000 invented notes, one word took about 0.1 s through the index, and a question with five words half a
second. Reading every note, as today, took 0.3 s for one word and up to 1.2 s.

### The check for outdated answers

One query found the answers whose source was edited later: 0.04 s for 400 answers in a graph with 74,000 notes, without a model.

### A comment that the privacy rules miss

Logseq stores a comment on one block under that block, so our rules cover it. A comment on several selected blocks is stored next to them, directly on
the page. I tagged one of two blocks `#Private`, hid that tag from models, and read the page with the Orchestrator's own tools as a cloud model:

| Comment on                        | `get_page` | `search_blocks` |
| --------------------------------- | ---------- | --------------- |
| The private block alone           | Hidden     | Hidden          |
| The private block and an open one | **Shown**  | **Shown**       |

Pages that are private as a whole aren't affected. The browser engine uses the same rules, so it probably has the same gap. I didn't test that.

The fix: a comment area gets the strictest rule of all blocks it belongs to. Logseq lists them in `logseq.property.comments/blocks`.

## What Logseq is building

The [Journal bot][bot] is in Logseq's source since 9 December and in builds newer than 2.0.4. You write a request in today's journal and link the
bot's page. The answer appears there.

**Worth copying:**

- A job is a normal task on the page `<bot>/schedule`, with Logseq's own Scheduled and Repeat. Its memory is a page too.
- A repeat can skip missed days (`++`), so a week of sleep doesn't lead to seven runs.
- Every run has a fixed id, so a restart can't run it twice.
- 👀 means seen, Doing means taken, and new memory is dropped if you edited the memory page meanwhile.

**Not worth copying:** it starts Codex with `danger-full-access` and approvals set to `never`, and has no privacy filter. We would add what is
missing: your privacy rules, cards, runs that only read, and local models.

## What to build

### 1. Changes that can't overwrite you

Send all changes of a card to Logseq's graph server as one batch that starts with the guards:

```clojure
;; thread-api/apply-outliner-ops [repo, ops, options], tested on Logseq 2.0.4
ops     [[:transact [[[:db.fn/cas [:block/uuid #uuid "…"] :block/title "text on the card" "text on the card"]] {}]]
         [:save-block [{:block/uuid #uuid "…" :block/title "new text"} {}]]
         [:batch-set-property [[#uuid "…"] :logseq.property/status :logseq.property/status.todo {}]]]
options {:outliner-op :logseq-ai-answer}   ; without this label, Undo hits an older change
```

- **If a guard fails,** nothing is written. The model reads the notes again and shows a new card, once.
- **If the cursor is in one of the notes,** wait until you leave it. The panel can ask Logseq. Without the panel, a fresh change to that
  note in the live stream is the sign to wait. Then only the first half second of typing stays unprotected.
- **Deleting needs one more look.** The guard covers text, status and place, but not a new block under the note. Read those again
  right before the delete.
- **The names of these operations change** in newer Logseq versions. Check the version, and fall back to the CLI with a fresh read.

**Undo for a whole answer** needs our own record: the text before and after, fields, and links to deleted blocks. It uses the same
guard, so it leaves alone what you edited since. A deleted block can come back under its old id, and then its links can be repaired. This
corrects harness step 1, which says that they stay broken.

First test: the five tools from the harness document on the fake graph. Then in AI Sandbox, edit a note while its card waits, and accept
the card.

### 2. Search for each word

**Built on 24 December** in Orchestrator 0.28.165, with three differences: it uses the graph queries of the Orchestrator instead of Logseq's index, longer words
count more instead of rare ones, and Chinese works too. The reasons are in the decisions log of [PLAN.md](PLAN.md).

Ask Logseq's index once per word, all at the same time, and rank the notes by how rare their words are. Read each hit again through the
privacy filter before a model gets it. This needs no copy of your notes, as you decided on 23 December.

- Tell the model which words were found and which were in no note.
- Keep search by meaning separate. Mixing both lists made the ranking worse in our earlier tests.
- Chinese needs its own way to split words. This method doesn't help there.

First test: the same 374 questions before and after, then five questions of your own.

### 3. Tasks for the AI

```text
TODO Compare the three pump suppliers in my notes
     Assignee: AI      Scheduled: Friday 07:00
```

You assign a task to a page called "AI". An assignee is safer than a command in the text: text pasted from a website stays text and doesn't fill in a field.

1. The Orchestrator sees the task in the live stream and reads it again through the privacy filter.
2. A card asks once per job: what runs, with which model, how often. The AI can't create or change a job without that card.
3. When it starts, the task becomes Doing and gets 👀. The run can only read.
4. The answer goes into a comment, changes wait on a card, and the task becomes In Review. A repeating task is set to Done, and Logseq moves
   its date.

The rules, most of them learned by others from failures:

- **Every run leaves a line on the page "AI",** also "nothing new". You get a notice only if there is something to read. In
  [one team's report][silent-jobs] on about 40 scheduled jobs, 22 things went wrong in eight weeks, and some failures stayed unnoticed for 13
  hours to 60 days. Most of the silent ones were found by a person who looked at the output.
- **Failed and missed runs are always shown.** A missed job runs once after a restart, not once for each missed day.
- **It shows within ten seconds that it has started.** [Linear][linear] asks this of every agent.
- **A cheap check comes first.** If no note in its area has changed, the model isn't called. [Hermes][hermes-cron] does this.
- **It stops when ignored.** After three results that you didn't open, the job pauses and says so. This rule is my own idea.
- **There is a limit per day.**
- **An answer from a local model is marked for local models only,** as `@ai` answers are today. This has to hold for comments, too.

Build "once, at a set time" first, then repeating. Today's schedules move here. They work only with Claude and are lost when the Orchestrator
restarts.

First test: a task for five minutes from now, with a restart of the Orchestrator in between. It must run exactly once.

### 4. Answers that know they are outdated

An answer saved in a note keeps links to its sources. One query finds the answers whose source was edited later, or that have a newer
note linked to the same source. Show it quietly under the answer: "2 sources changed since 3 December · Refresh". Refresh puts the old and the new
text on a card.

Code should do this, because models don't do it reliably. In [one test][stale], a model noticed the outdated fact in 92% of cases when asked about it, but
rejected a question that was built on it in only 30%.

The same check could cover the assumptions of a decision and lines in AI Memory. An edited typo counts as a change, too, so show what
changed.

First test: save an answer, edit one of its sources, and look for the line.

### 5. Objections as comments

"Challenge this" on a block: the AI looks for notes that disagree, failed tries and later corrections, and writes at most three comments. You
answer in the thread. The note itself stays as it is.

Only when you ask. In [a week with 16 writers][proactive], 58% of 1,100 unasked suggestions were ignored. Help on selected text was used
most often (54%), and help during pauses was mostly ignored (64%).

Start each comment with "AI:", because Logseq 2.0.4 doesn't show who wrote it. Close the [privacy gap](#a-comment-that-the-privacy-rules-miss) first.

First test: one note with a known contradiction, and one without. The second must get "nothing in your notes disagrees".

### 6. A history tool

A reading tool for recorded changes: when a task went to Doing, how long it stayed there, how often a date moved. Status and Priority are recorded
already. For Scheduled and Deadline, "Record property history" has to be switched on once per graph. I tested that on a throwaway graph.
It starts from that day, so switching it on early pays off.

First test: "Which tasks were in Doing for more than two weeks?" against a count by hand.

### 7. A plan before large changes

For "sort this page" or "tag these 120 notes", the AI first writes a short plan. Each step says what happens, to how many notes, and who does
it: you or the AI. You edit the plan and approve it. Then one card shows all changes, and step 1 applies all or none.

- People [approve 97% of single prompts][auto-mode] from Claude Code. They turn down 39% of plans, but only 3% of single requests. A plan gets read.
- With [a shared plan in a document][cocoa], 16 people felt more in control (4 against 3 points) and found it just as easy to use.

First test: a page with 30 mixed notes. Change one step of the plan and check that the card follows it.

### 8. Skills the model can open

Harness step 10 has the design: names and one line each in the prompt, the text on request. [SkillsBench][skillsbench] adds limits:

| Skills                          | Change in solved tasks |
| ------------------------------- | ---------------------: |
| Written by people               |           +16.6 points |
| Written by the model for itself |          −8.1 to −11.5 |
| One to three at a time          |             +18 to +19 |
| Four or more                    |                    +10 |
| Short or standard length        |         +19.0 to +21.5 |
| Long and complete               |                   +0.7 |

So: at most three open at once, short, and a skill written by the AI counts only after you edited and approved it.

Later, our MCP server could offer the same skills to Claude Desktop and Claude Code. [Skills over MCP][mcp-skills] came out on 18 December and
need Claude Code 2.1.331 or newer.

First test: "Prepare my call with Anna" should open the right skill. "What is the capital of Peru?" should open none.

### 9. Dashboards on request

"Show my open questions by project" creates a query block with a table. It stays current by itself and uses no tokens. The model needs only the
names of tags and fields, never the rows, so it suits private notes, too.

Let the model choose from a fixed set of filters, and let code write the query. People find these queries hard enough that somebody built
[a web page for them][query-builder].

First test: "tasks finished per month" against a count by hand.

### 10. Night work with the local model

A local model needs minutes for a long prompt. At night that doesn't matter. Good first jobs: fill in one field for one tag, list likely duplicates,
collect loose ends for the morning. Results wait as drafts. Run it only on power and with a time limit, because a laptop without a fan
gets hot.

First test: one night, one tag, 30 notes. Count how many values were right.

## Flows

| Flow                   | You                                                 | The AI                                                                        | Needs step     |
| ---------------------- | --------------------------------------------------- | ----------------------------------------------------------------------------- | -------------- |
| Hand over a question   | Assign a task with a date                           | Reads, answers in a comment, sets In Review                                   | 3              |
| Weekly review          | One repeating task with that skill                  | Three items at most, or "nothing this week"                                   | 3, 8           |
| Living answer          | Save an answer in a note                            | Says when a source changed                                                    | 4              |
| Watch a decision       | Add assumptions and a review date                   | Compares them with newer notes on that date. Today the date is only displayed | 3, 4           |
| Second opinion         | "Challenge this" on a block                         | Objections as comments, with sources                                          | 5              |
| Trace an idea          | "How did my view of X change?"                      | A dated list from notes and history                                           | 6              |
| Large tidy-up          | "Sort this page"                                    | Plan, one card, Undo                                                          | 1, 7           |
| Experiment on yourself | A question, two variants, one number a day          | A repeating reminder, a table, and a word when there is enough data           | 3, 6, 9        |
| Before a meeting       | A task with the time of the meeting                 | One page from your notes, an hour before                                      | 3, 8           |
| Loose ends             | A repeating task for a local model                  | A morning list of promises without a result                                   | 3, 10          |
| Read a PDF             | Highlight a passage and ask                         | Explains it, links related notes, adds a note under the highlight             | Not tested yet |
| Ask from the phone     | Write the task on the phone, if the graph is synced | The Mac answers in the same note                                              | 3, Logseq Sync |

[A study of a chat that plans self-experiments][casebot] found it easier to use than its comparison (I read only excerpts).

## Skills to paste

Paste this under the page "AI skills". Then use **+ → Skills**. I checked that Logseq pastes it correctly and that our skill reader accepts all nine. I
haven't tried them with a model.

A model wrote these drafts, and the table in [step 8](#8-skills-the-model-can-open) says what that can mean. Put them into your own words,
try each one twice, and delete those that don't help. The five research skills in the plugin already cover investigations and experiments.

```text
- Weekly review
  What needs me this week, three items at most.
  - Look at my journal of the last seven days, tasks with a date, and projects that changed.
  - Show at most three items. Each needs a reason, a link to the note and one next step.
  - Pick only what is late or has changed: an overdue task, a decision that a newer note disagrees with, a promise to someone without a result.
  - If nothing needs me, say so in one line. Don't summarize the week. Don't change notes.
- Decision record
  Write a decision down so that I can check it later.
  - Take what you can from this chat and my notes. Ask only for what is missing: what I rejected and why, and what must stay true.
  - Write one sentence with the decision, the rejected options with one reason each, two or three assumptions, the sign that would prove me wrong, and a review date.
  - Use my own words for the reasons. Mark everything you guessed.
  - Show me the draft before you save it.
- Strongest objection
  Argue against this note with my own evidence.
  - Say the claim in one sentence, the way I would agree with it.
  - Look for notes that disagree, tries that failed and later corrections. Search with other words too.
  - Give one objection, the strongest, with its source. Then say what would have to be true for me to be right anyway.
  - If nothing in my notes disagrees, say that, and name the observation that would settle it.
- Meeting preparation
  One page before I talk to someone.
  - Find the page of the person or client and everything that links to it, in order of date.
  - Write five short parts: where we stand, what I promised and whether it is done, what they promised, open questions, and one thing not to forget.
  - Link every line to its note. Say how old the newest note is.
- Loose ends
  Promises, questions and plans that nobody closed.
  - Read the last 30 days, or the page I name. Look for sentences that promise, ask or plan something.
  - For each one, look for a later note or a finished task that closes it. Leave out the closed ones.
  - List at most ten, oldest first, each with a link and one suggestion: do it, ask, drop it, or give it a date.
  - Make tasks only for the ones I choose.
- Idea interview
  Help me develop an idea without writing it for me.
  - I write the idea first. If I have not, ask me for one sentence and stop there.
  - Ask one short question per message. Take turns: a fact from my notes, then a comparison from another field.
  - After three questions, ask me for three versions and let me choose. Then ask what must be true and what would break it.
  - Don't offer your own version unless I ask. End with a test: the claim, the smallest try, the number that decides, and what would prove it wrong.
- Trace an idea
  How my view of something changed over time.
  - Find the first note about it, then every note where my view changed. Search with other words for the same idea.
  - Show a list by date: what I believed then, in my words, and what changed it. Keep the day I wrote it apart from the day it happened.
  - End with what I believe now, what I never explained, and one open question.
- Plan against reality
  What I planned, what happened and why.
  - Take the tasks or the project I name. Compare the planned day with the day it was finished, and list plans without a result. Say so where a day is unknown.
  - Use my own reasons. Where there is none, write "no reason noted".
  - Give one number for the usual delay, and the note behind the longest one. Suggest one change to how I plan.
- Page tidy-up
  Suggest a cleaner version of this page.
  - Read the whole page. First list the problems: doubles, empty headings, notes under the wrong heading, tags used differently than on similar pages.
  - Then propose at most ten changes on one card. Move, don't rewrite, and keep my words.
  - Never delete. Put what could go into the list, so that I can do it myself.
```

"Idea interview" follows the study in [AGENT-IMPROVEMENT-RESEARCH.md](AGENT-IMPROVEMENT-RESEARCH.md#the-dialog). "Trace an idea" and "Loose ends" are close to
commands that Obsidian users [wrote for Claude][obsidian-brain]. "Plan against reality" gets better with step 6.

## What to skip

- **Logseq's bot as it is.** Full disk access, no approvals, no privacy rules.
- **A daily summary of everything.** OpenAI [ended its own, Pulse,][openai-notes] in June and moved such updates into scheduled tasks. A job should answer
  a question that you asked.
- **Skills that the AI writes and keeps by itself.** The numbers in step 8 are against it.
- **Automatic tidying,** until Undo for a whole answer exists.
- **Logseq's Markdown Mirror as food for an agent.** It writes your pages as plain files, which models search well, but it ignores our privacy rules.
- **Pages that a model rewrites all the time.** In [Anthropic's test][memory-parts] on 350,000 files, such pages plus search got 61% and search alone 53%. That
  is a gain, but step 2 and harness step 3 come first and cost no tokens.
- **Cards drawn into notes as the base of a feature.** See [above](#what-logseq-already-has-for-an-agent).
- **Flashcards in bulk.** I found no good evidence for them.

## What you need to decide

1. **May the Orchestrator write through Logseq's graph server?** So far it only reads there, with one call, and all its writes go through the CLI. The guard and
   the batch exist only on the server. Logseq can change this interface at any time, so the CLI stays as the fallback.
2. **May the Orchestrator listen to the live stream?** It carries the text of your notes. The Orchestrator would take only the ids from it and read each note through
   the privacy filter.
3. **May history be switched on for Scheduled and Deadline in your graph?** Without it, the AI can't see that a task slipped.

## How far to trust this

- **None of this ran on your real notes, and no step was tried with a model.** I used Demo with Logseq open, a small
  throwaway graph, and one with 70,000 invented notes.
- **The search questions are invented.** Trust the order of the methods more than the percentages. I measured quality on the small set and speed on the large one.
- **The interface is internal.** The recipe in step 1 works on 2.0.4. Test it again after every Logseq update.
- **The studies are small or about other work.** Cocoa and the writing study had 16 people each. SkillsBench covers science, media, security and
  software. None of them used Logseq.
- **Makers report their own numbers,** for example Anthropic's on prompts and memory.
- **I read pages through a tool that summarizes,** so check the wording before you quote them. For CASEbot I saw only excerpts, for the scheduled jobs the summary.

## Sources

- Logseq: [Journal bot][bot], [its scheduled tasks][bot-scheduled], the code of the installed 2.0.4
- Other agents: [Linear's rules][linear], [Hermes' schedules][hermes-cron], [Notion's agents][notion-agents], [Claude's skills over MCP][mcp-skills],
  [ChatGPT release notes][openai-notes], [Obsidian commands][obsidian-brain]
- Measured by the makers: [Claude Code's auto mode][auto-mode], [parts of agent memory][memory-parts]
- Papers: [SkillsBench][skillsbench], [Cocoa][cocoa], [proactive writing help][proactive], [scheduled jobs that fail silently][silent-jobs], [STALE][stale],
  [CASEbot][casebot]

[auto-mode]: https://claude.com/blog/auto-mode-default-in-claude-code
[bot]: https://github.com/logseq/logseq/pull/14398
[bot-scheduled]: https://github.com/logseq/logseq/pull/15216
[casebot]: https://doi.org/10.1145/3772318.3791551
[cocoa]: https://arxiv.org/abs/2412.10999
[hermes-cron]: https://hermesagent.com/docs/user-guide/features/cron
[linear]: https://linear.app/developers/agent-best-practices
[mcp-skills]: https://claude.com/resources/articles/skills-over-mcp-tasks-and-more
[memory-parts]: https://www.anthropic.com/research/components-of-agent-memory
[notion-agents]: https://www.notion.com/help/custom-agents
[obsidian-brain]: https://github.com/vinipx/brain
[openai-notes]: https://help.openai.com/en/articles/6825453-chatgpt-release-notes
[proactive]: https://arxiv.org/abs/2609.01588
[query-builder]: https://discuss.logseq.com/t/introducing-the-logseq-db-query-builder/34794
[silent-jobs]: https://arxiv.org/abs/2606.14589
[skillsbench]: https://arxiv.org/abs/2602.12670
[stale]: https://arxiv.org/abs/2605.06527
