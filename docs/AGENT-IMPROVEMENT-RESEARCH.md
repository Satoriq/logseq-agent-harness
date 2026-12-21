# What to add next: search, analysis, ideas and a second brain

Research from 2026-12-21, checked against plugin 0.1.170, Bridge 0.28.146 and Logseq 2.0.4. Nothing here is built yet.

It covers the same subject as [LOGSEQ-AGENT-RESEARCH.md](LOGSEQ-AGENT-RESEARCH.md), which was written in a separate session
and is unfinished. [How the two reports relate](#how-this-relates-to-the-other-report) is at the end.

## Short answer

Build one thing first: a **notes table in the Bridge's memory**. It is a private copy of the notes the AI is allowed to see,
rebuilt when the Bridge starts and never written to disk. All five areas gain from it:

| Area         | What the table makes possible                                           |
| ------------ | ----------------------------------------------------------------------- |
| Agent        | Answers that say "all 61" or "50 of 61", never a silent cut             |
| Search       | Ranked word search in any language, with date, tag and property filters |
| Analysis     | Exact counts, averages, trends and comparisons over the whole graph     |
| Ideas        | Finding notes that share many sources but were never linked             |
| Second brain | "What changed since I last opened this project?"                        |

Then add, in this order: analysis questions, filling in properties, an idea dialog, a "have I thought of this before?"
check, and an overnight brief. The [build order](#build-order) has a first test for each.

## What I measured

### Search finds almost nothing by keyword today

The `search_blocks` tool looks for the whole query as one unbroken phrase, then sorts by title. A search for "pump whine"
misses a note that says "the pump started to whine".

I wrote 40 invented notes, half English and half Ukrainian, and ran 44 searches: word pairs, other word forms and whole
questions. Each search had one right note.

| Method                                                        | Right note first | In the top five |
| ------------------------------------------------------------- | ---------------: | --------------: |
| `search_blocks` rule (whole phrase)                           |                – |         1 of 44 |
| Logseq's own search box, called from the plugin               |                – |        38 of 44 |
| Ranked words (in-memory SQLite, BM25, word endings cut)       |         42 of 44 |        43 of 44 |
| Meaning only (Qwen3-Embedding 0.6B, the model the index uses) |         40 of 44 |        44 of 44 |
| Words and meaning combined                                    |         42 of 44 |        43 of 44 |

What this shows:

- **Meaning search is good.** It found every note. I ran the same model through Ollama, so the plugin's own score limits were
  not part of this test. In the plugin it works only when the index is on and the panel is open.
- **Word search is the weak part.** It matters for names, codes such as `ORB-71`, "find every", and whenever the index is off.
- **Logseq's own search is a fair fallback for browser-only models.** The plugin can call `logseq.App.search`, which is
  missing from the SDK's types. It pads its results with loosely similar notes: about 9 of every 10 hits lacked the words
  I searched for. Any use of it must drop those.

Forty notes is a small set. It compares matching rules and says nothing about ranking in a graph with tens of thousands of notes.

### The table is fast enough

| Step                                                       | Result                         |
| ---------------------------------------------------------- | ------------------------------ |
| Read 20,000 notes out of Logseq through its CLI            | 0.8 s, 4.3 MB                  |
| Read only recently changed notes                           | 0.2 s                          |
| Load 70,000 invented notes into memory                     | 0.8 s (Node), 0.9 s (Logseq's) |
| Extra memory for 70,000 notes                              | about 52 MB                    |
| Ranked search, counts by status and year, averages per tag | 1 to 6 ms                      |
| Pages that share the most linked notes                     | 14 ms                          |

It uses `node:sqlite`, which is built into both runtimes, so there is nothing to install. SQLite's own permission hook refused
writes, new tables, `ATTACH`, `PRAGMA` and extensions in the test.

One finding changes the design: an endless query kept running after I stopped its worker thread. It stopped only when it
ran in a **separate process** that could be killed.

### Other gaps in the current code

- `get_backlinks` reads 200 links in no particular order and shows 50 at most. On a busy page the newest can be missing, with
  no total shown.
- `list_tasks` filters only by status. With 61 tasks it shows 50, and the model's text does not say so.
- `find_by_property` checks the first 500 notes with that property. A match at position 501 is reported as "Nothing visible".
- `list_yesterday_blocks` covers only yesterday, though the reader underneath accepts any two dates.
- The 33 shared tools take roughly 4,500 tokens of every prompt (estimated at four characters each). At the 32 tokens a second measured earlier for a cold
  `gemma4:12b`, that is over two minutes before its first word.
- Logseq records every change of task status and priority by default. The plugin never reads that history.
- No test measures whether answers or search results are good.

## 1. Agent and workflow

**Say what was covered.** Every list, search and count should return "showing 50 of 61, newest first" to the model as well as
to the panel. A wrong "nothing found" costs more trust than a slow answer.

**Test on real questions.** Anthropic suggests
[20 to 50 simple tasks drawn from real failures](https://www.anthropic.com/engineering/demystifying-evals-for-ai-agents).
Keep the questions about real notes in a private file outside this repo. Put the invented notes in the repo.

**Give important answers a second reader.** Agents
[rate their own work too kindly](https://www.anthropic.com/engineering/harness-design-long-running-apps). For an
investigation, a separate model call should get only the claims and the quoted notes, and mark each claim as supported,
contradicted or not shown. Keep this for work the user asks to have checked, because it costs a second run.

**Save workflows as notes.** A block tagged `#Recipe` with a name and instructions could appear as a command in the panel. The
user can then edit "Weekly review" in Logseq. A recipe is note text, so it must not be able to turn on tools or skip approval.

**Make schedules last.** Schedules work only with Claude and end when the Bridge restarts. Store them in the Bridge for every
provider, tied to one graph, with a daily limit.

**Give local models fewer tools.** Choose about eight by task. In one study,
[refusing an answer until something had been read](https://arxiv.org/html/2608.02011v2) helped at minimal reasoning
(+3 to +9 points) and did not help at medium reasoning. Use that rule only for small models.

**Ask real questions.** `AskUserQuestion` accepts only yes or no. Two to four choices would let the agent ask "which project?".

**Leave out for now:** more agents working together, and building a knowledge graph with a model. In
[one comparison](https://arxiv.org/html/2607.25135v1), GraphRAG scored 21% and plain retrieval 49%. The authors tested their
own system there, so treat the gap as a direction.

## 2. Search

1. Replace the phrase match with ranked words from the notes table. Match the start of each word, so "насос" finds "насосі".
2. Combine it with the note index. Let an exact code or name through even when its meaning score is low. Today it can be dropped.
3. Add filters the user already thinks in: between two dates, with this tag, on this page, with this property.
4. Return a short list with the page, the date and the matching line. Let the agent open the full note when it needs it.
5. Show links newest first, with the total and a way to get the next page.

Agents do better with several plain search tools than with one clever one.
[A-RAG](https://arxiv.org/html/2602.03442v1) scored 74.1 with word search, meaning search and reading, against 52.8 for simple
retrieval on the same questions. In
[another study](https://arxiv.org/html/2605.15184v1), word search beat meaning search in all ten model pairs tested when
results came straight back to the model. Neither used personal notes.

## 3. Analyzing data

Questions such as "how often did I skip training after a late night?" need every matching note, and search returns only the
best few. On a set of 138 such questions, an agent that could filter, combine and count sets of documents
[scored 72%](https://arxiv.org/html/2607.25135v1). An agent with word and meaning search scored 32%, and plain retrieval 31%.

**`analyze_notes`.** The model writes one read-only SQL query over the notes table. The result shows the numbers, how many
notes were counted, how many were skipped for a missing value, and links to the notes behind each number. Strong models can
write the query themselves. Small ones should pick from ready-made analyses.

**"Fill in properties".** Free text cannot be averaged. The user picks a tag, for example `#Experiment`, and the AI proposes
values such as `result`, `duration` and `cost` from each note. The user reviews them as one table, with the sentence each
value came from. `update_blocks` already accepts 200 changes per card. After that, answers are exact and repeatable.

**Task history.** With Logseq's own records the agent could answer "which tasks reopened?" and "how long does work sit in Doing?".

A pattern in personal notes is a hypothesis. The answer should say how many notes it rests on, and what else could explain it.

## 4. Finding ideas and making inventions

### The dialog

The best evidence I found is a [CHI 2026 experiment](https://arxiv.org/html/2510.23324) with 486 people. Everyone in the guided
groups wrote an idea first.

| What the AI did                       | Quality | Variety | Feels like my idea |
| ------------------------------------- | ------: | ------: | -----------------: |
| Asked questions and offered analogies |    2.96 |   0.379 |               5.71 |
| Rewrote the person's idea             |    3.11 |   0.309 |               5.03 |
| Gave three suggestions                |    2.78 |   0.333 |               5.24 |
| Free chat                             |    2.70 |   0.378 |               4.99 |
| No AI                                 |    2.68 |   0.343 |               6.11 |

Free chat was no better than working alone. Rewriting gave the highest quality, but the ideas grew more alike and felt less
like the person's own. Asking questions also raised quality, and kept the variety.

So "Develop this idea" on a block should run like this:

1. The user writes the idea in one line, before the AI says anything.
2. The AI asks one short question per message. It alternates between a fact from the user's own notes and a comparison from
   another field, such as "a ship solves this with separate compartments; what would that look like here?".
3. The user writes three variants and picks one.
4. The AI asks about the weak points: who needs it, what must be true, what would break it.
5. The result becomes a short test card, saved only after approval.

**Test card:** what is missing today, the claim, the smallest test, the number that decides, what would support it, and what
would prove it wrong. In [the paper this comes from](https://arxiv.org/html/2608.22948v1), the last field made ideas easier to
check. It did not make them better.

### Where the material comes from

- **Notes from distant topics.** Across [45,000 generated ideas](https://arxiv.org/html/2610.39060), ideas built from the same
  papers were 6 to 18% less varied than ideas built from none. Pooling ideas from different sets of papers made most of them
  10 to 18% more varied. The dialog should draw on two or three separate parts of the graph.
- **Comparisons by structure.** [Searching for problems with the same shape in other fields](https://arxiv.org/html/2605.11258)
  raised variety by 90 to 173%.
- **Missing links.** The table and the note index can list notes that are close in meaning, or share many sources, but were
  never linked. This is an experiment: I found only the vendor's own claims that such gaps lead to better ideas.

Keep the method simple. [A November study](https://arxiv.org/html/2611.24887) found no consistent gain from formal creativity
steps over free back-and-forth.

### "Have I thought of this before?"

Checking a whole idea at once works badly.
[A checker that splits it into one to four claims](https://arxiv.org/html/2610.36511v1) and compares each with earlier work caught
97% of copies and wrongly rejected 1.5% of new ideas. Without that comparison, false alarms rose to 11.8%.

In Logseq, search the user's notes for each claim first, and the web only if web access is on. Report each claim as "you wrote
this in March", "you tried this and it failed" or "nothing similar found in what I searched".

## 5. Second brain

**An overnight brief.** In [a study of 30 people](https://arxiv.org/html/2609.37267v1), 98% would accept help prepared overnight, even
if it needed fixing. Only 27% would accept correct help that competed with what they were doing. These were answers about
imagined situations. One dismissible note in the morning fits this better than pop-ups during the day.

It should hold three items at most, each with its reason and a link: a decision that new notes contradict, a test that is due,
a task that has not moved. An empty brief is a good result.

**Reopening a project.** One command shows the last decision and why it was made, what changed since the last visit, and the
next open question.

**Topic pages that cite their notes.** In [Karpathy's version](https://gist.github.com/karpathy/442a6bf555914893e9891c11519de94f),
the AI keeps summary pages up to date and files good answers back into them. Use such a page as a map that points at notes. A
commenter there measured summary pages alone at 0.64, against 0.89 for searching the sources. I could not verify that number.

**A health check.** Once a month, list duplicate pages, tags used once, unlinked notes and decisions that disagree. Every fix
goes through approval.

**Results of tests.** Link each test card to what happened. Failed attempts are what the "thought of this before" check needs most.

## Build order

Each step can be tested alone, in the "AI Sandbox" graph.

| Step | Build                                                     | First test                                                              |
| ---- | --------------------------------------------------------- | ----------------------------------------------------------------------- |
| 1    | Notes table, ranked `search_blocks`, totals in every list | The 44 searches above, plus 20 of the user's own questions              |
| 2    | `analyze_notes` in a separate process                     | "Tasks finished per month" matches a hand count; an endless query stops |
| 3    | "Fill in properties" for one tag                          | Ten notes: check every value against its sentence                       |
| 4    | "Develop this idea" dialog and test card                  | Three real ideas; compare with a normal chat                            |
| 5    | "Have I thought of this before?" and the second reader    | Five old ideas in new words, five new ones                              |
| 6    | Saved schedules, overnight brief, project reopening       | A week of briefs: count how many items were useful                      |
| 7    | Recipes from `#Recipe` blocks                             | Edit a recipe in Logseq and run it                                      |

Step 1 comes first because steps 2, 5 and 6 read the same table. The idea dialog needs almost no code and could be tried
at any time as a custom instruction.

## Rules the notes table must follow

- Build it **after** the privacy filter. Notes are cloud-visible, local-only or hidden, so cloud and local models need separate
  tables. A count over hidden notes would reveal them.
- Rebuild it when a privacy rule changes, and drop it when the graph changes.
- Keep it in memory only. The decision of 2026-12-01 rejected a word index because it would put a second copy of note text on
  disk. This one would not, but the text does stay in the Bridge's memory while it runs.
- Run model-written SQL in a separate process with a time limit, a row limit, and only listed SQL functions.
- Handle deleted notes. Reading "changed since" does not report them.

**Decision needed from the user:** whether an in-memory copy of the allowed notes is acceptable.

## How this relates to the other report

I ran the five checks in [logseq-agent-probes.mjs](research/logseq-agent-probes.mjs), and all five results reproduce. That report
agrees on honest search results, on analysis and on testing ideas. It has more detail on interface wording and saved
investigations.

- It proposes a small typed query language for analysis. I suggest SQL, because the runtime already has it and it was fast and
  could be locked down. The typed form is still the better choice for small local models.
- It links to a "section 8" and a `WORKFLOW-LAB.md` that do not exist.
- I have not checked its paper citations.

## How far to trust the sources

I read the relevant numbers in the text of the papers on co-creation, set operations, novelty checks, test cards and
proactive help. For the November study, the 45,000-idea study and the analogy study I read only the abstract. None of the studies
used Logseq or personal notes, so the user's own questions are the test that decides.
