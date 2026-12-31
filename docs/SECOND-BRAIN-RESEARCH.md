# A second brain in Logseq: the flow, the design and what to build

Research from 2026-12-24, checked against Logseq 2.0.4, Orchestrator 0.28.164, panel 0.30.215 and plugin 0.1.194. Nothing here is
built or decided yet.

How does a thought get in, who puts it in its place, and how does it come back when you need it? This document answers that for
our stack. It builds on [HARNESS-RESEARCH.md](HARNESS-RESEARCH.md) (the prompt, tools and checks),
[AGENT-FEATURES-RESEARCH.md](AGENT-FEATURES-RESEARCH.md) (what Logseq can do for the agent) and
[PROJECTS-PLAN.md](PROJECTS-PLAN.md). "Harness 3" and "Features 3" mean step 3 in the first two.

## Short answer

**You write in the journal. Once a day, the AI suggests where your lines belong. Logseq builds the pages and lists from that.**

Most of it exists already: search, projects with dated decisions, memory, approval cards, voice input. Two parts are missing, and
a second brain depends on both: **a way in from any app that takes less than ten seconds, and someone who does the sorting.**

```text
You                              Logseq                                 The AI

a thought, in ten seconds   →    today's journal, in your own words
                                   │
                                   │  marks: Belongs to,           ←    suggests marks once a day,
                                   │  #Decision, #Question              you accept or correct them
                                   ▼
you open a project          →    its page: decisions, questions,   ←    drafts the current state,
                                 tasks, current state                   with dates and sources
                                   │
                                   ▼
you ask, decide or write    ←    what you wrote about it before    ←    finds it, links it, and says
                                                                        what disagrees
```

Three results decided the design:

1. **Sorting doesn't have to touch your text.** A field "Belongs to" on a journal line connects it to a project. In my test the text
   stayed the same letter for letter, the line appeared on the project's page, and removing the field took it off again.
2. **Logseq can fill the project page by itself.** With the right settings, the page gets the tabs "Decisions" and "Questions" from
   your journal. That needs no AI and is always up to date.
3. **Second brains fail because of upkeep and lost trust, not because a feature is missing.** So every step below has to save you
   work or make the notes more reliable. The rest is under [What to skip](#what-to-skip).

This is one order for all open lists. It would replace the orders in the two documents above:

| Order | Build                                                                                                                             | What you would notice                                                                                 | Size (estimate)   | Described in                |
| ----: | --------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------- | ----------------- | --------------------------- |
|     1 | Safe changes: cards that refuse when the note changed, Undo, the privacy gap in comments, a card for memories from text by others | Nothing you typed gets lost, and an evening's sorting can be undone                                   | Medium            | Features 1, Harness 1 and 2 |
|     2 | [Quick note](#2-quick-note)                                                                                                       | A thought is in the journal in seconds, from any app                                                  | Small             | New                         |
|     3 | Better finding: a search for each word, later notes, tools that Claude sees at once                                               | The AI's word search finds far more of the right notes. Built on 24 December in Orchestrator 0.28.165 | Three small parts | Features 2, Harness 3 and 6 |
|     4 | [Sort my lines](#4-sort-my-lines)                                                                                                 | One card in the evening, two minutes                                                                  | Medium            | New                         |
|     5 | [The project page](#5-the-project-page)                                                                                           | Open a project and see what is current and what is new                                                | Small             | New                         |
|     6 | [New lines meet open questions](#6-new-lines-meet-open-questions)                                                                 | "This may answer your question of 3 March"                                                            | Small             | New                         |
|     7 | Answers that know they are outdated, objections as comments, history                                                              | Saved answers stay reliable                                                                           | Three small parts | Features 4 to 6             |
|     8 | Tasks for the AI                                                                                                                  | The sort card and the weekly review prepare themselves                                                | Large             | Features 3, Harness 9       |
|     9 | A small tool set for local models, then night work                                                                                | Private lines get sorted too, for free                                                                | Medium            | Harness 4, Features 10      |
|    10 | A plan before large changes, skills the model opens, dashboards                                                                   | Large tidy-ups become safe                                                                            | Medium            | Features 7 to 9             |

**Why this order:** step 1 comes first because steps 4 and 8 make many changes. Steps 2 and 3 are small and help from the first day. Step 4 is
the heart of it, and a [skill you can paste today](#3-sort-my-lines-as-a-skill) shows whether it is worth building. Step 8 lets
things run by themselves, so they have to be good first. Harness 5, 7, 8 and 12 don't depend on this order.

**[Five parts work today](#try-it-today-without-code)** without any new code.

## Where second brains fail

| What goes wrong                          | What I found                                                                                                                                                                                                           | What follows for us                                                         |
| ---------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------- |
| **Getting a thought in takes too long**  | In [a study of 42 people][listit], half of all notes were written within 10 seconds, and speed was the top reason to use the tool. Obsidian's phone app is [rated 3.1 of 5][obsidian-report], because capture is slow  | One key, one line, Enter. No question about where it belongs                |
| **Sorting becomes a second job**         | One Obsidian user spent [30 to 40% of the time][ericma] on upkeep before an agent took over. In [a survey of about 51 people][pim], those who file promptly find more again. Elaborate structures helped only a little | Few marks. The AI suggests, you press Enter                                 |
| **Pages written by AI go wrong quietly** | In [a wiki with several hundred pages][wiki-scale], the change log was current, but old claims stayed on the pages. The Obsidian user above found [an invented claim in every fourth or fifth run][ericma]             | Lists come from queries. Written summaries are few, with a date and sources |
| **Old notes never come back**            | In the study of 42 people, a third of the notes were looked for again within ten days, and a fifth turned up by chance. So both ways count. [One writer][westenberg] deleted 10,000 notes after seven years            | A note comes to you when you open its project, person or question           |
| **The AI does the thinking**             | 405 pupils remembered more after three days if they had [taken notes][llm-notes] than if they had used a chatbot: 10.8 against 8.8 of 20 points. Most liked the chatbot better                                         | The AI sorts, finds and objects. The conclusions are yours                  |
| **You forget whose idea it was**         | One week later, people who had written up an AI's idea themselves [named the right source in 38% of cases][memory-gap]. The study had 184 people                                                                       | An idea from a chat keeps a link to that chat                               |
| **The tool goes away**                   | [Mem closes][mem-end] on 15 January 2027, and the links that its AI made can't be exported                                                                                                                             | Everything stays in Logseq as normal text, links, tags and fields           |
| **You approve without reading**          | Users of Claude Code [accept 93% of its permission prompts][auto-mode-eng]                                                                                                                                             | A wrong suggestion must do no harm and be easy to undo. A card isn't enough |

## The design

### Eight rules

1. **Mark, don't move.** A line stays on the day you wrote it. To sort it, the AI adds a field or a tag. It
   doesn't edit, move or delete the line.
2. **Count, don't write.** If a query can make a list, no AI writes it. Summaries by an AI pay off only where many notes have to be put
   together: in [Anthropic's test][memory-parts], such pages helped with questions across several documents (87 against 73%), but not
   clearly with questions about one.
3. **Your words stay yours.** Text by the AI carries `#ai`, as today. An idea that you took from a chat keeps a link to it, even if you
   write it up yourself. The records of a project already have a line "Source" for that.
4. **"Nothing" is a good answer.** Many lines need no place. [Andy Matuschak][matuschak-inbox] says that people trust an inbox that drops
   90% of its items, if the other 10% were the ones they cared about. So a line that nobody sorts leaves the list after 14 days.
5. **One card a day, ten lines at most.**
6. **Old notes come back when they fit,** which means when you open the project, the person or the question. Only decisions with a
   review date and the ideas you picked come back by calendar.
7. **The AI picks from a list.** For each line it returns one of your projects or "nothing", and code checks that. Text pasted from a website
   can then cause a wrong suggestion, but never an action.
8. **You can delete everything the AI added** and still have your journal.

### Five layers

| Layer         | In Logseq                                              | Who writes                         | Today                                         |
| ------------- | ------------------------------------------------------ | ---------------------------------- | --------------------------------------------- |
| Your words    | Journal, meeting notes, highlights                     | You. Imports are marked as imports | There                                         |
| Marks         | "Belongs to", `#Decision`, `#Question`, `#Idea`, tasks | You, or the AI after your Enter    | We read links and tags. Nothing suggests them |
| Current state | "Current state" and decisions of a project, people     | You, or a draft that you accepted  | There                                         |
| Lists         | Tabs, tables and queries                               | Logseq                             | Possible, but not set up                      |
| The AI's desk | AI Memory, AI chats memory, investigations, AI skills  | The AI and you                     | There                                         |

Each layer is made from the ones above it in this table. A mistake further down never damages what is higher up.

This also survives the native app that Logseq is developing, which gives plugins no access to the page. The marks, tabs and lists belong
to Logseq, and the Orchestrator can do the sorting.

### A field instead of a link

There are three ways to put a journal line into a project:

|                                 | Move the line               | Write a link into it                       | Set the field "Belongs to"    |
| ------------------------------- | --------------------------- | ------------------------------------------ | ----------------------------- |
| Your text                       | Same, but torn from its day | Changed                                    | Unchanged                     |
| Shows on the project's page     | Yes                         | Yes                                        | Yes                           |
| Counts for our Projects feature | Yes                         | Yes                                        | Yes, by reading the code      |
| Can replace newer text of yours | No                          | Yes, until [Harness 1][harness-1] is built | No, the text isn't part of it |
| Undo                            | Find the old place again    | Edit the text again                        | Remove the field              |

I tested the field on a throwaway graph. Our tool `update_blocks` can already do this: without new text, it writes only the field.

Three things to know:

- **A mark must have no template.** Logseq adds the template of a tag wherever that tag appears, no matter who sets it. In my test, one tag
  set from outside added two lines. Templates are right for tags that you set when you start to write, such as `#Meeting`.
- **Sorting is also sharing.** An app that may read one project also sees every line that belongs to it. The sort card has to say
  so. `#private` still wins.
- **Logseq counts a new field as an edit.** The check for outdated answers (step 7) has to compare the text. If it went by the time of the
  last edit, every sorted line would make old answers look outdated.

### A project page that fills itself

```text
Garden pond   #Project
Decisions | Questions                    ← Logseq, from your journal
- Current state                          ← you, or a draft that you accepted
- Decisions, Open questions, Tasks …     ← the headings of our Projects feature
Linked references                        ← every other line that belongs here
```

Logseq makes these tabs when a line has two things: a tag with "Enable bidirectional properties", and a field that accepts only pages with
`#Project`. In my test, "Decisions" held the decision of that project and "Questions" its question. A decision without a project stayed
out. Plain lines and tasks appear only in the linked references.

Our feature finds projects through the page "AI Projects", and Logseq needs the tag `#Project`. [Step 5](#5-the-project-page) brings the two together.

## The flow

| When                    | You                                                            | What happens                                                                                                         | Missing                                     |
| ----------------------- | -------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------- | ------------------------------------------- |
| A thought               | Press a key, type or speak one line, Enter                     | It is in today's journal, word for word. No AI, no question                                                          | Step 2                                      |
| A meeting               | Write under one line with `#Meeting`, or import the transcript | The template gives the outline: who, what was agreed, what is open                                                   | The tag and its template, by hand           |
| Morning, one minute     | Open Logseq                                                    | Three closed lists under today's journal: decisions to look at again, lines without a place, this day in other years | [Set it up][try-lists]                      |
| Opening a project       | Open its page                                                  | Tabs, the current state, and what is new since your last visit                                                       | Step 5                                      |
| A question              | Ask in the chat                                                | An answer with a link to each note. It says so if a newer note disagrees                                             | Step 3                                      |
| A decision or a text    | Write your own version first                                   | The AI brings objections and sources. The decision gets its reasons, assumptions and a review date                   | [Skills to paste][skills]                   |
| Evening, two minutes    | Open the sort card, correct it, Enter                          | Up to ten lines get their marks                                                                                      | Steps 4 and 6                               |
| Once a week, 15 minutes | Run the skill "Weekly review"                                  | Three things that need you, or "nothing this week"                                                                   | [Skill to paste][skills]. By itself: step 8 |
| Now and then            | Open "Flashcards"                                              | The ideas that you picked come back, at growing intervals                                                            | [Set it up][try-ideas]                      |

None of this is a duty. If you skip a week, your lines are still in the journal and the card shows the last 14 days.

### What happens to one line

1. **Monday, 14:05.** You type "Baxter: black liner 20% cheaper in March" and press Enter.
2. **Monday evening.** The card says: "Garden pond. May answer: Where do we buy the liner?" You press Enter.
3. **Wednesday.** You open Garden pond and see the line next to that question. You write "We wait for March", `#Decision`, review on 1 March.
4. **1 March.** The decision is in the list under today's journal, with its reason.
5. **A year later.** You ask "Why did we wait?" The answer quotes both lines, with their dates.

## What Logseq offers for this

| Feature                            | Use it for                                                                                                                                                    | How sure                                                                                                          |
| ---------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------- |
| Its command line                   | Quick notes from anywhere: 0.3 seconds, or 0.8 with Logseq closed. If today's page doesn't exist, it is made, with its template                               | Tested                                                                                                            |
| Fields that link to a page         | "Belongs to"                                                                                                                                                  | Tested                                                                                                            |
| Automatic tabs                     | The project page                                                                                                                                              | Tested, but not seen on screen                                                                                    |
| Queries under today's journal      | Lists without AI                                                                                                                                              | [The three lists](#4-three-lists-under-todays-journal) are tested. Their place on screen is only read in the code |
| A start page of your own           | Starting with your projects instead of the journal (`:default-home`)                                                                                          | Read in the code                                                                                                  |
| The flashcard scheduler            | Ideas that come back                                                                                                                                          | Tested that they show up. Intervals calculated from the code                                                      |
| Templates on tags                  | `#Meeting`, `#Project` and the journal day, never marks                                                                                                       | Tested                                                                                                            |
| Descriptions of tags and fields    | Instructions for the AI: "A decision is something I committed to, not an option"                                                                              | We don't send them yet. Part of step 4                                                                            |
| Quick add (`⌘E`) and the phone app | The way in inside Logseq and on the phone. The phone can also record speech and take text from other apps. To share a graph with the Mac it needs Logseq Sync | Documentation                                                                                                     |
| Tables on tag pages                | All projects by status, all open questions by project                                                                                                         | Documentation, and [one user's setup][newtags]                                                                    |
| Repeating tasks, comments, history | Work for the AI                                                                                                                                               | See [Features](AGENT-FEATURES-RESEARCH.md)                                                                        |

Be careful with these:

- **Too many tags.** Ask "is it a …?": a line _is a_ decision, a page _is a_ project. A topic is a link. About six tags are enough. The author
  of [the most detailed setup][newtags] I found [advises to use few][newtags-2], too.
- **Choices on a parent tag.** [One user][newtags-2] reported that a child tag didn't offer them.
- **The Library and assets pages.** Someone who has used this version for a year calls them [half-baked][hn].

## What to take from other apps

| From                                     | Take                                                                                                                             | Leave                                                                           |
| ---------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------- |
| Obsidian, as [its CEO uses it][kepano]   | Many links, hardly any folders, random old notes now and then, and a review in steps: days, months, years                        | Doing all of it by hand                                                         |
| [Obsidian's year 2026][obsidian-roadmap] | Many of its new features were about getting things in: widgets, share menu, quick capture, voice                                 |                                                                                 |
| [Tana][tana]                             | Fields with a description that tells the AI how to fill them                                                                     | A type for everything. One user finds that ["exhausting"][hn] as the notes grow |
| [Mem][mem-headsup]                       | Old notes that show up before a meeting and while you write                                                                      | Notes that live only on the maker's servers                                     |
| [Notion][notion-autofill]                | Fields that fill themselves when a page is added                                                                                 | Filling them without a look. Notion itself says to check important content      |
| [Granola][granola]                       | Your text in black, the AI's text in gray                                                                                        |                                                                                 |
| [Wikis that an AI keeps][karpathy]       | Summary pages for questions across many notes. One line per page as a map made the same quality [30 to 58% cheaper][progressive] | A wiki about everything. People who tried it report that errors pile up         |
| [Meta's second brain][meta]              | Details of a project are loaded only when they are needed. The first setup is suggested from recent work                         |                                                                                 |
| [Andy Matuschak][matuschak-inklings]     | Half-formed ideas come back soon if you added something, and much later if not                                                   |                                                                                 |
| [Tiago Forte][forte]                     | Projects before topics. Judgment stays with the person                                                                           | His folders. Fields and tags do that job here                                   |

Someone in the [Logseq discussion][hn] objects to all of this: notes don't organize themselves, the AI just "loses them for you". That is
why the AI here only suggests, and why the marks are few and visible.

## What to build

Only the new steps are described here. The table [at the top](#short-answer) says where to find the others. No new program, package or
model is needed.

| Where        | Add                                                                                                                        |
| ------------ | -------------------------------------------------------------------------------------------------------------------------- |
| Your graph   | Four tags and two fields, with a description on each that says when to use it                                              |
| Helper app   | The mode "Note"                                                                                                            |
| Orchestrator | A way in for quick notes that only the helper may use. The sorting: ask the model, write the marks, keep a record for Undo |
| Shared core  | Which lines need a place, which choices are allowed, and the privacy rules for both                                        |
| Plugin       | The sort card, the new line on the project card, and the comparison with open questions, which uses the note index         |

### 2. Quick note

The helper app already has a shortcut that works in every app, and its own access to the microphone. Give its window a second mode, "Note": type
or speak, Enter, and the window closes.

- The text goes into today's journal through Logseq's command line, word for word, without a model and without `#ai`.
- There is no approval card, because you typed it. So only this window may use that path, never a model, a tool or a connected app.
- The window shows the name of the graph. If the Orchestrator isn't running, it says so and keeps the text.

First test: ten notes in a row from another app, five of them with Logseq closed. All ten are in the journal, in order and letter for letter.

### 4. Sort my lines

1. **Code collects the lines:** top level, last 14 days, without a link, tag or field. That query is tested. Private lines stay out when a
   cloud model does the sorting.
2. **The model gets a short list:** those lines, your projects with one sentence each, their open questions and tasks, the descriptions of the
   marks, and the last 30 lines that you sorted. These examples are in your graph anyway, so your corrections teach it and
   nothing extra is stored.
3. **It returns only choices:** for each line a project or nothing, a mark or none, and the open item that it may answer. Code throws away
   everything that isn't on the list.
4. **The card shows ten lines at most:**

   ```text
   Sort my lines                                                  9 of 23 lines
   ☑ "Baxter: black liner 20% cheaper in March"     Garden pond
   ☐    may answer "Where do we buy the liner?"
   ☑ "We wait for March"                            Garden pond · Decision
   14 lines stay as they are.                                  Accept · Later
   ```

5. **Marks are ticked, answers aren't.** A mark is easy to undo. "May answer" and "may be done" change what counts as true, so you tick them yourself.
6. **Undo** takes back all marks of one card.

First test, before any card is built: an eval with invented journal lines. I have prepared 81 lines from 36 days, with 6 projects and 34 open items.
28 lines belong nowhere, and 17 look as if they closed an item but don't. Compare three ways: the note index alone, the local model, and a
small cloud model. The goal is no false closing and at most two wrong projects. Missing a line is fine.

### 5. The project page

- A project on "AI Projects" also gets the tag `#Project`. A page that has only the tag gets an offer: "Make this a project?"
- The tag alone must not be enough. The AI follows a project's "Instructions for the AI", so an imported page with that tag could give it
  orders. The list stays the gate.
- The card "Where it stands" gets one more line: "5 new lines since Friday". A click shows them.
- Your idea of 23 December fits in here: headings with a role, such as "Clients: one page per client". First send the role together with the
  instructions, then make one card per new page, after a look for an existing one.

First test: a project with ten journal lines, four of them marked. The tabs, the card and the chat name the same decisions.

### 6. New lines meet open questions

"Newer notes" already compares your decisions with what you wrote later. Do the same for open questions and open tasks. It uses the
note index inside Logseq, so it needs no chat model and costs nothing. The result appears on the sort card and on the project card. It
never closes a question by itself.

First test: 200 invented lines and 40 questions, half of them with an answer among the lines. At most one in ten suggestions may be wrong.

## Try it today, without code

Use AI Sandbox first. I tested the parts on throwaway graphs, but not together, and not in the app itself.

### 1. A quick note from any app

In Apple's Shortcuts app, add "Ask for Input" (Text) and then "Run Shell Script" with this line. Set "Pass Input" to "as arguments", and give the
shortcut a key. macOS will ask whether Shortcuts may run scripts.

```sh
"$HOME/.local/bin/logseq" upsert block --graph "AI Sandbox" --content "$1"
```

The line itself is tested: quotes, `%`, `$` and double spaces arrived unchanged. I didn't try it inside Shortcuts.

### 2. The marks

You make them by hand, because our tools can't create a field that links to pages. `⌘P` on a line adds a field, and a click on the field's name opens its
settings. For a tag, open its page and click the small triangle next to its name.

| Make                              | Settings                                                                                                         |
| --------------------------------- | ---------------------------------------------------------------------------------------------------------------- |
| The tag `#Project`                | Put it on the page of each project                                                                               |
| The field "Belongs to"            | Type: Node. Specify node tags: Project. Multiple values: on. UI position: End of the block. Hide empty value: on |
| The tags `#Decision`, `#Question` | Enable bidirectional properties: on. No template                                                                 |
| The field "Review on"             | Type: Date. Hide empty value: on                                                                                 |
| The tag `#Idea`                   | Extends: Card                                                                                                    |

Then write a line in the journal, add `#Decision` and "Belongs to", and open the project's page. The tab should be there.

### 3. "Sort my lines" as a skill

Paste this under the page "AI skills". It has the same form as the [nine skills](AGENT-FEATURES-RESEARCH.md#skills-to-paste) from yesterday. I
haven't tried it with a model.

```text
- Sort my lines
  Suggest where my unsorted journal lines belong, ten at most.
  - Read my journal pages of the last seven days. Look only at lines at the top level that have no link, tag or field, and nothing linked under them.
  - Read the page "AI Projects", and the open questions and open tasks of each project.
  - For each line choose one project from that list, or nothing. Nothing is a good answer. If you have to guess, choose nothing.
  - Choose Decision only if the line says that I decided something. Choose Question only if I ask something that is still open.
  - Show a table with at most ten lines: the line, the project, the mark, and why in five words. Say how many lines you left alone.
  - Then make one card with update_blocks: set the field "Belongs to" and add the tags. Never send new text for a line, never close a task, never delete anything.
  - At the end, name the lines that may answer an open question or finish a task, with links. I close those myself.
```

Use it for a week and count: how many suggestions were right, and how long did it take? That decides about step 4.

### 4. Three lists under today's journal

Open Settings → General → Edit config.edn, keep a copy of the file, and add this inside the outer braces. If `:default-queries` is there already,
replace it, because a name may appear only once. Your own lists replace the two that Logseq shows now (tasks in Doing, and Todo for the next days).

```clojure
:default-queries
{:journals
 [{:title "Decisions to look at again"
   :query [:find (pull ?b [*])
           :in $ ?today
           :where
           [?tag :block/title "Decision"]
           [?tag :block/tags :logseq.class/Tag]
           [?b :block/tags ?tag]
           [?field :block/title "Review on"]
           [?field :db/ident ?name]
           [?b ?name ?page]
           [?page :block/journal-day ?day]
           [(<= ?day ?today)]]
   :inputs [:today]}
  {:title "Lines without a place"
   :query [:find (pull ?b [*])
           :in $ ?start ?today
           :where
           [?page :block/journal-day ?day]
           [(>= ?day ?start)]
           [(< ?day ?today)]
           [?b :block/parent ?page]
           [?b :block/title ?text]
           [(not= ?text "")]
           (not [?b :block/refs _])
           (not [?b :block/tags _])
           (not [?child :block/parent ?b]
                [?child :block/refs _])]
   :inputs [:14d :today]}
  {:title "This day in other years"
   :query [:find (pull ?b [*])
           :in $ ?today
           :where
           [(mod ?today 10000) ?date]
           [?page :block/journal-day ?day]
           [(< ?day ?today)]
           [(mod ?day 10000) ?same]
           [(= ?same ?date)]
           [?b :block/parent ?page]
           [?b :block/title ?text]
           [(not= ?text "")]]
   :inputs [:today]}]}
```

I ran these three exactly as printed, through the function that Logseq uses for them, and each found the right lines.

After you have looked at a decision again, move its "Review on" to a later day or delete it. The third list is an idea from
[a Logseq user][stephanmax], who likes it best for finding old notes again.

### 5. Ideas that come back

Put `#Idea` on a half-formed thought. It then shows up under "Flashcards" in the left sidebar. Use the buttons like this:

| Button | Meaning for an idea                             | Comes back after                |
| ------ | ----------------------------------------------- | ------------------------------- |
| Easy   | The first time, always                          | 6 days                          |
| Hard   | "I added something"                             | 10 days, then 16, then 23       |
| Good   | "Not now"                                       | 20 days, then 60                |
| Easy   | "Not for a long time" (from the second time on) | 43 days, then about nine months |

"Again" brings it back within minutes, so you don't need it here. The first time, "Hard" and "Good" do the same. I calculated the days from the code of
the scheduler.

## What to skip

- **An AI that moves, rewrites or merges your notes by itself.** Marks do the same job, and you can take them back.
- **A wiki about everything, kept by an AI.** See rule 2. Ask for a summary page when you need one.
- **Sorting while you write.** It slows down the one step that has to be fast.
- **A daily summary.** The reason is in [Features](AGENT-FEATURES-RESEARCH.md#what-to-skip).
- **Folders, or a tag for each topic.** Links and search cover both.
- **Cleaning up old notes.** In [the survey][pim], deleting and archiving didn't help people to find things and may even hurt. Old journal
  lines are in nobody's way.
- **Flashcards for everything.** Only for a few ideas and facts that you pick. Write the answers yourself.
- **A second database outside Logseq.** You decided that on 23 December.

## What you need to decide

1. **A field or a link for sorting?** I recommend the field, because it leaves your text alone.
2. **May four tags and two fields go into your real graph,** after a trial in AI Sandbox?
3. **Which model sorts?** A local one may read private lines, but is slow and not tested for this. A cloud model would get only the lines
   that aren't private.
4. **Does the card come by itself in the evening, or only when you open it?** I recommend the second until step 8 is built.

## How you would know that it works

After four weeks, look for three signs. This yardstick is my own, not from a study.

1. You write more lines than before, and don't think about where they belong.
2. The upkeep takes less than three minutes a day.
3. About once a week, an old note changes something that you do.

If the third sign is missing, stop building and find out why.

## How far to trust this

- **No model has sorted lines for this research yet.** That is the biggest open question. If fewer than about eight in ten suggestions are right,
  the card costs more than it saves.
- **My tests ran on small throwaway graphs with invented lines.** I didn't read your notes, and I haven't seen the tabs, the field at the end of
  a line or the three lists on screen.
- **I found no study that measured whether a second brain improves decisions or work.** What exists is about notes, memory and finding things again.
- **The studies are small or about something else.** The one with 42 people is from 2009 and lasted ten days. The pupils were 14 and 15 years old and read
  two texts. The survey asked people about their own habits.
- **Some rows rest on one person:** the upkeep of the Obsidian user, the large wiki, the comments about Tana and Logseq.
- **I read most pages through a tool that summarizes.** Of Mem's closing, Meta's report, Granola and the 10,000 deleted notes I saw only
  search excerpts. I checked the numbers of the three studies on notes, chatbots and memory in the papers themselves.

## Sources

- Logseq 2.0.4: its [documentation of the database version][logseq-docs] and the code of the release
- Logseq users: [a detailed setup with tags][newtags] and [its second page][newtags-2], [a logbook][stephanmax], [a discussion with praise and
  complaints][hn]
- Studies: [quick notes][listit], [habits of finding and filing][pim], [notes against a chatbot][llm-notes], [who had the idea?][memory-gap],
  [one-line summaries as a map][progressive], [researchers with Obsidian][obsidian-study]
- Obsidian: [how its CEO uses it][kepano], [roadmap][obsidian-roadmap], [a yearly report card][obsidian-report], [a user with an agent][ericma]
- Methods: [inboxes][matuschak-inbox] and [half-formed ideas][matuschak-inklings] by Andy Matuschak, [Tiago Forte on AI][forte], [10,000 deleted
  notes][westenberg]
- Other apps: [Tana][tana], [Mem][mem-headsup] and [its end][mem-end], [Notion][notion-autofill], [Granola][granola], [Meta][meta]
- Wikis kept by an AI: [comments on Karpathy's idea][karpathy], [one at large scale][wiki-scale], [Anthropic's test][memory-parts]
- Approvals: [Claude Code's auto mode][auto-mode-eng]

[auto-mode-eng]: https://www.anthropic.com/research/claude-code-auto-mode
[ericma]: https://ericmjl.github.io/blog/2026/3/6/mastering-personal-knowledge-management-with-obsidian-and-ai/
[forte]: https://fortelabs.com/blog/introducing-the-ai-second-brain/
[granola]: https://www.granola.ai/blog/ai-vs-manual-note-taking
[harness-1]: HARNESS-RESEARCH.md#1-safe-changes
[hn]: https://news.ycombinator.com/item?id=48896229
[karpathy]: https://omiid.me/notebook/66/i-read-all-1-061-comments-on-karpathy-s-llm-wiki-gist
[kepano]: https://stephango.com/vault
[listit]: https://people.csail.mit.edu/emax/papers/listit-chi.pdf
[llm-notes]: https://researchdmr.com/files/LLM_Notes_Reading_Comp.pdf
[logseq-docs]: https://github.com/logseq/docs/blob/master/db-version.md
[matuschak-inbox]: https://notes.andymatuschak.org/Inboxes_only_work_if_you_trust_how_they%E2%80%99re_drained
[matuschak-inklings]: https://notes.andymatuschak.org/Spaced_repetition_may_be_a_helpful_tool_to_incrementally_develop_inklings
[mem-end]: https://dev.to/shripathy/mem-is-shutting-down-how-to-export-your-notes-before-15-january-2a0l
[mem-headsup]: https://get.mem.ai/blog/introducing-mem-2-0
[memory-gap]: https://arxiv.org/abs/2509.11851
[memory-parts]: https://www.anthropic.com/research/components-of-agent-memory
[meta]: https://medium.com/@AnalyticsAtMeta/how-we-built-an-ai-second-brain-for-60k-knowledge-workers-78c507dd795b
[newtags]: https://discuss.logseq.com/t/introducing-newtags-with-examples/32310
[newtags-2]: https://discuss.logseq.com/t/introducing-newtags-with-examples/32310?page=2
[notion-autofill]: https://www.notion.com/help/autofill
[obsidian-report]: https://practicalpkm.com/2026-obsidian-report-card/
[obsidian-roadmap]: https://obsidian.md/roadmap/
[obsidian-study]: https://arxiv.org/abs/2509.20187
[pim]: https://academic.oup.com/iwc/article/38/5/774/8377849
[progressive]: https://arxiv.org/abs/2607.04576
[skills]: AGENT-FEATURES-RESEARCH.md#skills-to-paste
[stephanmax]: https://stephanmax.com/my-logbook-with-logseq/
[tana]: https://tana.inc/docs/ai-for-builders
[try-ideas]: #5-ideas-that-come-back
[try-lists]: #4-three-lists-under-todays-journal
[westenberg]: https://medium.com/westenberg/i-deleted-my-second-brain-b7a65bce3717
[wiki-scale]: https://www.mpt.solutions/karpathys-llm-wiki-works-heres-what-broke-when-i-ran-it-at-real-scale/
