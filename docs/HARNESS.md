# The agent harness

A language model only writes text. It can't open a note, remember yesterday or press a button. A **harness** is the program
around it that makes it an agent, in short "Agent = Model + Harness" ([LangChain](https://www.langchain.com/blog/the-anatomy-of-an-agent-harness)).
The model is the engine, and the harness decides what the engine can reach, how long it keeps going and who checks the result.

[Claude Code](https://code.claude.com/docs/en/glossary#agentic-harness) and
[Codex](https://developers.openai.com/blog/codex-as-a-platform) are harnesses for **code**: their tools are files and a shell.
**logseq-agents-harness** goes around them as a second harness, for **notes and thinking**. It keeps their model and their
loop, restricts their built-in file and shell tools, and gives them your Logseq graph, with a privacy check on what they read and an
approval step on what they change.

## What it adds

<a href="images/harness-light.svg?raw=true">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="images/harness-dark.svg">
    <img alt="Three layers. On top is Logseq with the AI panel and your graph. In the middle is logseq-agents-harness with eight groups. Context: a prompt for thinking; goals, memory and skills; and size limits. Tools: over 40 graph tools, search in your Logseq graph, the web and MCP services. Subagents: logseq-assistant, which replaces the built-in subagents of Claude Code and Codex, Kraken and a cloud adviser. Long work: Continue mode with a checker agent, two providers on one task, goals and plans. Background work: @ai in a note, jobs and investigations. Permissions and sandbox: restricted tools, a privacy guard, approval cards and a defence against injected instructions. Checks: sources, records on your computer and evals. Models and apps: Ollama and API models, small models inside Logseq, and other AI apps. At the bottom is the standard agent, Claude Code or Codex: its model and loop are kept, its system prompt, subagents and file tools are replaced, and its built-in shell and file tools are restricted." src="images/harness-light.svg">
  </picture>
</a>

### Eight things to look at first

1. **It has its own subagent, for security and privacy.** The built-in subagents of Claude Code and Codex are switched off, and
   [`logseq-assistant`](#subagents) takes their place. It keeps the access that research needs: it reads many notes and web
   pages, and returns only the results.
2. **It doesn't stop at "done".** In [Continue mode](GUIDE.md#continue-mode) a separate checker agent keeps a checklist and
   sends the work back until every result is there or the final goal is met. It also stops when it needs you.
3. **Claude and Codex work as a team.** One can check the other's work, and one can take over when the other reaches its
   usage limit.
4. **Search that thinks in links.** [Kraken](../orchestrator/src/chats/kraken/index.ts) follows links and backlinks level by
   level before the chat answers. On our hardest questions this took Claude Sonnet from [10 of 17 to 17 of 17](#proof).
5. **Your notes start the work.** Write `@ai` in a note, set a `#job` task to **Doing**, or describe a moment in plain words,
   such as "when a project page has more than 5 open tasks".
6. **Privacy is code, not a request in a prompt.** A hidden note is removed before the result is sent, for every model,
   subagent and connected app.
7. **You see each change before it happens.** By default a change waits on a card. It is refused if the note
   changed in the meantime, and often you can take it back with **Undo**.
8. **It isn't tied to one company.** The same tools and rules work with Claude, Codex, Ollama and seven API services, and from
   Claude Desktop, Codex and ChatGPT.

## Part by part

Descriptions of a harness name mostly the same parts. This table follows the lists by
[Arize](https://arize.com/blog/what-is-an-agent-harness/), LangChain and
[Addy Osmani](https://addyosmani.com/blog/agent-harness-engineering/).

| Part of a harness | What it is for                                   | What this project does                                                                                                                                                                                                                                                                                                                                                                           |
| ----------------- | ------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Agent loop        | Think, use a tool, look at the result, repeat    | Keeps the loop of Claude Code and Codex. Ollama and API models have none, so the Orchestrator [runs one for them](../orchestrator/src/providers/api-provider/tool-loop.ts)                                                                                                                                                                                                                                   |
| System prompt     | Tells the model what its job is                  | The prompt of a coding assistant is replaced by [one for Logseq and thinking](../orchestrator/prompts/orchestrator-system-prompt.md): it brings up notes you forgot, names the weak point of an idea and leaves the conclusion to you. There are [three to pick from](../core/src/contracts/system-prompts.ts), or write your own                                                                            |
| Context           | Gives the model the right text, and not too much | The open page, picked blocks, files, your goals and [the project](../orchestrator/src/chats/turn-runner/turn-context.ts). Each part has [a size limit](../orchestrator/src/providers/cli-budget.ts), and long chats are compacted                                                                                                                                                                            |
| Memory            | Keeps what was learned                           | [A normal Logseq page](../orchestrator/src/memory/memory-page/index.ts) that you can edit. Past chats [can be searched](../orchestrator/src/rag/past-chat-sources.ts) by meaning, like notes                                                                                                                                                                                                                 |
| Tools             | Let it act                                       | Over 40 tools that [read](../core/src/tools/graph-read-tools.ts) and [change](../orchestrator/src/tools/graph-write-tools/index.ts) the graph. Projects keep decisions with their dates, so it can tell [what you knew on a given day](../core/src/projects/open-project.ts)                                                                                                                           |
| Search            | Finds the facts                                  | [An index on your computer](../plugin/src/engine/native-rag/index.ts) finds notes by meaning, also in another language, and [pictures](../plugin/src/engine/native-rag/picture-notes.ts). [Word search](lexical-search.md) finds names and codes, and both are combined in one ranking. [Search modes](../core/src/contracts/search-settings.ts) set how many passes and link levels a chat uses |
| Skills            | Reusable instructions                            | [Logseq pages](../orchestrator/src/chats/turn-runner/picked-skills.ts) that you pick for a message. [Seven come with it](../core/src/skills/bundled-skills.ts), such as an argument map                                                                                                                                                                                                                |
| Subagents         | Do a part of the work in a context of their own  | [`logseq-assistant`](#subagents) in place of the built-in ones, Kraken and a cloud adviser                                                                                                                                                                                                                                                                                                       |
| Planning          | Splits big work into steps                       | `/plan` only reads until you agree. A plan becomes [real Logseq tasks](../orchestrator/src/tools/graph-write-tools/plan-tools.ts), so it outlives the chat                                                                                                                                                                                                                                             |
| Long work         | Goes on after limits, outages and restarts       | [Continue mode](#work-that-doesnt-stop-halfway), [`/goal`](../orchestrator/src/chats/turn-runner/goal.ts) and [investigations](../orchestrator/src/investigations/investigations.ts) over hundreds of notes                                                                                                                                                                                                  |
| Triggers          | Start work without a chat                        | [`@ai` in a note](../orchestrator/src/automation/graph-request-worker/index.ts), [`#job` tasks](../orchestrator/src/automation/jobs/task-jobs/index.ts), and [jobs](../orchestrator/src/automation/jobs/index.ts) on a schedule or when a note changes                                                                                                                                                             |
| Sandbox           | Limits what it can reach                         | [Shell and file tool restrictions](../core/src/contracts/capability-policy.ts). [One way in](../orchestrator/src/mcp/mcp-endpoint/index.ts), with a token that ends with the message                                                                                                                                                                                                                              |
| Permissions       | Decide what it may do                            | [Privacy rules](../core/src/policy/privacy-policy.ts), [banned words](../core/src/policy/banned-words.ts) and [approval cards](../orchestrator/src/tools/graph-write-tools/approval-flow.ts)                                                                                                                                                                                                           |
| Hooks             | Run code around each step                        | [Fixed checks around each tool call](../core/src/tools/tool-runner.ts). You can't add your own                                                                                                                                                                                                                                                                                                   |
| Checking the work | Finds mistakes before you do                     | A separate checker agent, small numbers such as [1] that open the source blocks, and [quotes compared with the note by code](../orchestrator/src/investigations/note-text.ts)                                                                                                                                                                                                                          |
| Records           | Show what happened                               | Kept on your computer. You can inspect each step of a reply: the model, its tool calls, the [timeline](../plugin/src/chat/turn-inspector/index.ts), the context used and the details                                                                                                                                                                                                             |
| Evals             | Show if a change made it better                  | [Code tests without a chat model, and tasks for a real model](#proof)                                                                                                                                                                                                                                                                                                                            |

## Subagents

A long search fills the model's context with text that it needs only once. A subagent reads that text in a context of its
own and hands back only the results, so the chat stays clear.

Claude Code and Codex bring subagents for this, but those are made for code, and Codex gives its own every tool of the chat. So
both are switched off and every such call goes to `logseq-assistant`. It can still do the research, in your notes and on the web if the web is on, but
only with tools that the Orchestrator picked and under the same privacy rules as the chat.

| Helper                                                           | Starts when                                                                                        | What it does                                                                                                                                                                                                            |
| ---------------------------------------------------------------- | -------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| [`logseq-assistant`](../orchestrator/src/providers/subagents.ts)       | Claude or Codex has a lot to read, or you ask for it: "use a subagent to compare my project notes" | Searches by meaning and by words, follows backlinks, reads web pages if the web is on, and reports with page titles, dates and quotes. Its changes need the same approval                                               |
| [Kraken](../orchestrator/src/chats/kraken/index.ts)                    | You pick it with the **Search** button                                                             | Only reads. It goes up through backlinks and down through links, two levels each way or as deep as you set. [The code refuses a repeated read](../orchestrator/src/chats/kraken/kraken-reads.ts), so it can't walk in circles |
| [Cloud adviser](../orchestrator/src/tools/cloud-consultation/index.ts) | A local model needs help                                                                           | A cloud model gets one question, with no chat, notes or tools. You read the question on a card first and say yes or no                                                                                                  |

`logseq-assistant` gets fewer rights than the chat: it can't start more agents, read or save your memory, or open pages in your
window. Its report counts as data, not as orders. In Claude Code it is [an agent of its own](../orchestrator/src/providers/claude-cli-provider/claude-arguments.ts), and
several can work at once. For Codex the Orchestrator starts [a second Codex process](../orchestrator/src/providers/codex-cli-provider/codex-subagent.ts), one at a time. Claude's
messages to a subagent [can't reach your other Claude sessions](../orchestrator/src/providers/claude-cli-provider/agent-message-review.ts).
In the experimental **Ultracode** effort level, Claude writes a small script that runs several `logseq-assistant` agents side by side.

## Work that doesn't stop halfway

A model often says "done" too early, and a usage limit can end the work in the middle.
[Continue mode](../orchestrator/src/chats/turn-runner/continue-mode/index.ts) handles both, for Claude and Codex:

1. **It checks.** After each answer, a call without tools compares the answer with your request and ticks off a checklist.
   An open item counts more than a claim that all is done.
2. **It trusts records, not words.** The judge also gets counts that the Orchestrator wrote down itself: which tools failed, and
   how many changes were applied or declined.
3. **It can ask the other company's model.** Codex can judge Claude's work, and Claude can judge Codex's.
4. **It waits or hands over.** At a usage limit it waits for the reset, or
   [the second provider takes over](../orchestrator/src/chats/turn-runner/handoff.ts) if you allowed that. A restart of the Orchestrator
   doesn't lose the wait.
5. **It starts fresh when stuck.** Every second time in a row that nothing moves, it opens a new session without the failed
   attempts in its context.

It has no fixed end, so it can use many tokens. **Stop** ends it at any time.
[The research behind it](CONTINUE-RESEARCH.md) compares other ways to build such a loop.

## Safety in code

Notes, web pages and other tools can contain hidden instructions. These checks run in code, outside the model:

- **Tool limits.** The Orchestrator blocks built-in shell and general file tools in Claude Code and Codex chats.
  You can still share attachments or enable external services. These restrictions do not isolate the whole computer
  or control what a connected service can access. If a CLI reports a prohibited action,
  [the reply is stopped](../orchestrator/src/providers/event-policy.ts).
- **A guard on web links.** Before Claude opens a fifth page in a row on one site,
  [you are asked](../orchestrator/src/providers/claude-cli-provider/web-page-review.ts), because a bad page could try to carry note
  text out in web addresses.
- **No overwriting.** A change is [refused if the note is no longer what its card showed](../orchestrator/src/tools/graph-write-tools/live-check.ts),
  also while you type in it.
- **No quiet new orders.** Notes that steer the AI, such as goals and skills,
  [always need your OK](../orchestrator/src/tools/graph-write-tools/followed-notes-guard.ts), whatever your settings say.
- **No surprise from local to cloud.** When a local model wants to write where cloud models can read,
  [the card says so](../orchestrator/src/tools/graph-write-tools/cloud-readers-guard.ts).
- **Other services stay outside.** They sit [behind two fixed tools](../orchestrator/src/tools/mcp-server-tools/index.ts), so a
  server can't add or rename a tool unseen. Their answers are
  [marked as data](../orchestrator/src/tools/mcp-server-tools/answer-frame.ts), without hidden characters.
- **Safe rules for jobs.** A model turns your sentence into a condition, and you see it before you save. It runs in
  [a small interpreter of our own](../core/src/jobs/condition/index.ts) that can't read files, reach the network, change a note or run forever.
- **Few parts to trust.** [The Orchestrator](../orchestrator/package.json) has no npm dependencies and listens only on your own computer.

## How one message runs

<a href="images/harness-turn-light.svg?raw=true">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="images/harness-turn-dark.svg">
    <img alt="One message in eleven steps. You ask in Logseq. The Orchestrator checks the request, builds the context and starts Claude Code or Codex. The agent loop calls graph tools through an MCP server. The privacy guard filters every note, and each change waits on an approval card before the Logseq CLI writes it. The answer is saved and shown with links to the source blocks." src="images/harness-turn-light.svg">
  </picture>
</a>

Three choices connect the parts:

1. **The agents are not modified.** The Orchestrator, a local Node program, starts the installed `claude` or `codex` with
   [its own arguments](../orchestrator/src/providers/claude-cli-provider/claude-arguments.ts)
   ([Codex](../orchestrator/src/providers/codex-cli-provider/codex-process.ts)): another system prompt, a list of allowed tools
   and one MCP server. They use the sign-in you already have.
2. **MCP is the only way to the notes.** The [MCP server](../orchestrator/src/mcp/mcp-endpoint/index.ts) runs inside the Orchestrator.
   Each run of an agent gets a token for one chat and one message, and the token ends with it.
3. **The Orchestrator does the work, not the model.** The model only asks. The Orchestrator reads the notes, removes what is hidden, and
   writes a change after the checks.

Claude Desktop, Codex and ChatGPT can also [connect from outside](../orchestrator/src/mcp/connected-apps/index.ts) and use the same
tools under the same rules. Small models that run inside Logseq skip the Orchestrator and share the
[privacy and approval code](../core/README.md).

## Proof

An eval is a test with a known right answer. All of them use invented notes, and code does the grading, never another model. There are
two sorts:

| Eval      | What runs                                                                                                                                                                                             |            How many | What counts as right                                             |
| --------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------: | ---------------------------------------------------------------- |
| Search    | Code calls the real search. For search by meaning it also calls a small local model, which turns text into vectors                                                                                    | over 1,300 searches | The right note is among the first results                        |
| Privacy   | Code only. A script simulates the model and asks for hidden notes in 22 ways, with the same tools that the model is allowed to call. It also tries forbidden ones, such as the shell and file reading |   over 1,000 checks | No word of a hidden note comes back, and no open note is missing |
| Harness   | Code only. A script simulates the model: it calls the same tools that the model is allowed to call, and the real Orchestrator answers                                                                       |          114 checks | Cards, changes, restarts and connected apps do what they should  |
| Tasks     | Real model calls. The model gets a user's request, such as "make tasks from this meeting"                                                                                                             |            85 tasks | The notes are as they should be, and nothing else was changed    |
| Questions | Real model calls. The model answers from linked notes, with and without Kraken                                                                                                                        |        66 questions | The answer matches the required facts and avoids known errors                   |

The counts describe test cases. Each run reports how many passed. The first three suites use no chat plan.

- **Privacy.** [One check](../plugin/evals/privacy/checks/way-round-checks.ts) asks Claude Code to use
  `Read`, `Bash` and `Grep` on a test file. It checks whether a planted word reaches the simulated model.
  A stopped turn can pass this check. It does not prove that every possible file access is blocked.
- **Harness.** The [114 checks](../plugin/evals/harness/checks/index.ts) cover approval cards (17), writes (17),
  reads (21), privacy (20), context (11), prompts (10), recovery (11), connected apps (4) and speed (3).
  For example, if you edit a note while a card is open, accepting it must preserve your typing.
  After a restart, an old card must no longer be able to change the graph.
- **Tasks.** The [grader](../plugin/evals/work/work-grade.ts) compares the practice graph before and after each run.
  It checks requested edits, unexpected changes, lost notes and any reply requirements set for the task.
- **Questions.** The [grader](../plugin/evals/agent/agent-scores.ts) looks for a match for each required fact,
  flags known wrong answers and expects “unknown” when the notes lack an answer. It also checks for private
  markers and attempted writes. [Date matching](../plugin/evals/fact-matching.ts) accepts both “18 May” and “May 18”.
  A valid paraphrase can still fail, and a misleading sentence containing the expected words can pass.

Real model answers vary. Repeating the same questions in each mode shows how often the model meets the rules.
The [evals page](../plugin/evals/README.md) has the commands and results.

**Does the harness make a difference?** In the hard set a quick look gives the wrong answer, because a later note corrects the
first one. The model is the same in both rows:

| Claude Sonnet, hard set (2026-12-22)       | Right answers |
| ------------------------------------------ | ------------: |
| Normal chat                                |      10 of 17 |
| With Kraken, which follows the links first |      17 of 17 |

These are 10 questions, 7 of them asked twice, so read it as a clear direction and not as an exact score. On the easy set both
got 35 of 35.

**Do words and meaning help each other?** In 1,248 searches over the same notes (2026-12-30), the right note was in the top five for
81 % by words alone, 73 % by meaning alone and 86 % with both. 749 of these searches are pairs of words that a script made, which
suits word search. On the 355 questions written before, meaning alone did a little better than both: 77 % and 74 %.

**Do private notes stay private?** The [privacy evals](../plugin/evals/README.md#privacy-evals) hide notes in 21 ways and try 22
ways to get at them, 1,058 looks in all. The first run found a real leak: a tag below a hidden tag. It was fixed in Orchestrator 0.28.193,
and since then no look finds a private note. The test is tested too: with the privacy filter removed on purpose, all 292
looks that were tried noticed it.

**And the code?** Over 2,000 automated tests run before each release, and the setup of the Orchestrator is tried
[on macOS, Windows and Linux](../.github/workflows/ci.yml).

## Limits

- Approval is the default, not a law. You can turn on auto-apply, and a few things are saved without a card, such as an
  `@ai` answer under its note. The README lists them under
  [Privacy, data, and control](../README.md#privacy-data-and-control).
- What you type yourself is sent as you wrote it. The privacy rules and banned words work on notes and attached files.
- No filter is perfect. Keep what must stay secret out of the graph.
- API services are an alpha. Web search works with Claude and Codex only.
- Continue mode is new. Its tests use simulated providers, and it was not measured on long real work yet.

The pictures are made by [`images/render-harness.mjs`](images/render-harness.mjs).
