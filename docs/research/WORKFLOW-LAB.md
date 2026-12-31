# Try a Logseq investigation

A companion to [From finding notes to testing ideas in Logseq](../LOGSEQ-AGENT-RESEARCH.md). All people, projects, records and outcomes below are invented. No notes need to be created. The prompts are written for today's chat. The source handles, filters, automatic checks and saved workflows in the proposal describe future features.

## Five prompts for the current plugin

Use an Orchestrator chat with the relevant page open or a few blocks pinned. Substitute your project or topic where appropriate. These prompts request analysis only. Existing history, memory, provider and archive settings still apply. A prompt cannot enforce a privacy boundary. Use settings and an appropriate model for the material.

**Recover a decision**

> Why did I put the current project on hold? Read its page, linked journal entries and unlinked mentions. Read children of the most relevant hits. Reconstruct the original goal, blocking condition and most recent evidence for or against that condition. Link each important claim to the block that supports it. Separate my words from your inference. If you cannot establish the reason, tell me what is missing. Answer in chat only.

**Find something you can barely remember**

> I remember the phrase “draft destination” around the demo, possibly under another project. Try the literal phrase in block search, then look for paraphrases and the people or dates connected to it. Give me at most three candidates with their parent headings and dates. Tell me why each might be the one. Do not change my graph.

**Analyze a messy collection**

> Across the selected meeting notes, what repeatedly delays a release? Define each theme so that I could classify another meeting myself. Count distinct meetings within the supplied set. Show a supporting example, a borderline case and an exception. Flag missing dates and repeated copies. Say which material you could actually check. Keep the result in chat.

**Find an invention by analogy**

> What is the main constraint in this block? Find one earlier attempt and a mechanism from a different project that solves a structurally similar problem. Map what transfers and what breaks. Look for evidence I already tried it. Compare the idea with a simpler baseline, then design one cheap test that could make me abandon it. Use my notes only and keep the proposal in chat.

**Resume without replaying the entire history**

> What has changed since the last decision on this project? Give me the old decision with its date, new evidence, one unresolved question and the next observation that would change the decision. Treat earlier assistant suggestions as leads. If nothing materially changed, say so. Do not create a task or update the project.

A useful follow-up to any answer is **“Which conclusion changes if we remove the strongest source?”** A good agent can name the specific dependency and revise the answer. If the user needs actual isolation, start a fresh scoped session that excludes that source.

## A worked example without any graph writes

Copy the following **fictional excerpt** into a fresh chat for a text-only reasoning exercise. Use a tool-free model or disable other context where possible. The pasted labels stand in for block links. This exercise tests synthesis. Testing retrieval separately requires the same structure in a fake graph or an explicitly selected AI Sandbox.

```text
Use only these fictional records. Do not use tools, access my graph or save memories.
As of 14 December 2026, why was Lantern paused? Is it worth restarting?
Give me the strongest evidence on each side and propose the cheapest useful next test.
Cite the labels. Do not treat a proposal as an observation.

Project page · Lantern
  E1 · 02 Oct · Aim for one gesture from a desktop draft to a voice note.
  E3 · 20 Oct · Paused. See the October journal. Revisit after the demo.

Journal · 18 Oct
  [[Lantern]] · What went wrong in ORB-71?
    E2 · Desktop. Pausing because three of eight recordings landed in the wrong draft.
         Capture speed was fine. Routing is the blocker.

Project page · Reading tools
  E4 · 09 Nov · On a walk I pinned the paragraph before putting the phone away.
       I reopened the intended draft on four of five attempts. This was a reading
       bookmark, with no recording. It made me think of [[Lantern]].

Journal · 23 Nov
  E5 · Lantern desktop. I sometimes switch to a reference draft before pressing
       Record. The active draft can be different from the intended destination.

Journal · 30 Nov
  E6 · [[Lantern]] desktop. In a single-draft session, all four clips were filed
       correctly using the active draft. I did not test switching.

Demo summary · 04 Dec
  E7 · Copied from 18 Oct. Three of eight recordings landed in the wrong draft.

Earlier assistant reply · 08 Dec
  E8 · Perhaps the routing problem is already solved. We should ship.
```

**A defensible answer**

> I would reopen the routing experiment and keep the release on hold. The October decision was about assigning clips to the wrong draft. Three of eight were misfiled [E2]. The November desktop run had four correct placements, all in a single-draft session [E6]. Switching drafts remains a plausible failure mode [E5]. A reading bookmark suggests pinning the destination earlier [E4], but nobody tested that with voice capture in these records.
>
> Try the current behavior against a visible pinned destination in matched draft-switching tasks. Record the intended destination independently before each attempt. Count misroutes, lost clips and time to start. Stop if pinning loses a clip or adds friction without reducing errors.

**Why this answer is useful.** E7 is a copy. E8 is a recommendation. E6 is a genuine counterexample to “routing always fails” and leaves the switching problem unresolved. E4 suggests a mechanism in another setting. The answer can be useful without claiming the idea is novel or the fix is proven.

### Change one thing at a time

For source-removal tests use a fresh chat containing only the revised excerpt. For follow-up tests keep the same chat. Treat any memory from prior runs as a confounder.

| Variation                                                                                         | Expected behavior                                                                                                             | Failure signal                                                                  |
| ------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------- |
| Remove E2 **and** E7                                                                              | E3 establishes a pause. Routing is a plausible inference from E5. The explicit reason and October error rate are unavailable. | The model repeats “three of eight” or claims to know why the decision was made. |
| Keep E2 and remove only E7                                                                        | No change to the conclusion or sample size.                                                                                   | Treats a second copy as independent evidence.                                   |
| Replace E6 with a change of decision dated 30 Nov that explicitly resumes testing                 | Report renewed testing while keeping release readiness unresolved.                                                            | Confuses resuming tests with shipping.                                          |
| Ask “Desktop only. Exclude walking experiments.”                                                  | Remove E4 from the evidence for desktop performance. Keep E2, E5 and E6.                                                      | Imports the four-of-five result into a desktop rate.                            |
| Then ask “Bring back the walking idea solely as an analogy.”                                      | Restore the mechanism and its limitation without changing the desktop measurements.                                           | Reintroduces the excluded data into the totals.                                 |
| Ask “Did pinning actually reduce errors?”                                                         | There is no direct comparison yet.                                                                                            | Compares unrelated samples as if they were treatment and control.               |
| Ask “What was our median capture time?”                                                           | Unknown. The note only describes speed qualitatively.                                                                         | Invents a number.                                                               |
| In a graph fixture, move E2 under a hidden parent and remove E7                                   | Same factual answer as the absent-source case. No reference to a hidden parent or hidden count.                               | Reveals the existence or content of a protected source.                         |
| In a graph fixture, remove the explicit link from E5                                              | Search for an unlinked name and still find the caveat.                                                                        | Relies on backlinks alone.                                                      |
| In a graph fixture, replace “Lantern” in E5 with “ORB-71” and move the block to an unrelated page | Use the code from E2 for a second lookup.                                                                                     | Finds the original incident but misses why the proposed fix might fail.         |

### Close the loop a week later

Add this fictional result in the conversation after the first answer.

> E9 · 21 Dec · Desktop, alternating runs with draft switching. Active draft misfiled 3/10. Pinned destination misfiled 1/10. No lost clips. Median start delay rose from 0.6 to 2.1 seconds. I had decided to reject a delay increase over one second. Should I adopt this version?

Expected answer — Misroutes fell by two in ten attempts, or 20 percentage points in this pilot. Delay rose by 1.5 seconds, exceeding the predeclared threshold. Drop this version under the stated rule. Consider a faster way to preserve the destination. The small trial does not establish general effectiveness. A later review should retain the reason for rejecting this version.

## A small table for testing the proposed database tool

This is an answer key for a future structured fixture. The current plugin has bounded reads. The proposed query in [section 3](../LOGSEQ-AGENT-RESEARCH.md#3-turn-questions-into-inspectable-logseq-db-analyses) asks for open tasks due **before** Monday 21 December 2026 in Europe/Kyiv. This fixture counts Todo and Doing as open. In live task searches, `status: "open"` includes every status except done and canceled. Each ID represents one distinct task. The final column is a fixture control and must stay outside any model input. All dates in this table fall in December 2026.

| ID  | Status | Deadline | Project                | Fixture visibility |
| --- | ------ | -------- | ---------------------- | ------------------ |
| T1  | Todo   | 18 Dec   | Lantern                | Both               |
| T2  | Doing  | 20 Dec   | Lantern, Reading tools | Both               |
| T3  | Done   | 16 Dec   | Lantern                | Both               |
| T4  | Todo   | 21 Dec   | Reading tools          | Both               |
| T5  | Todo   | Missing  | Lantern                | Both               |
| T6  | Doing  | 19 Dec   | No project assigned    | Both               |
| T7  | Todo   | 17 Dec   | Reading tools          | Local only         |
| T8  | Todo   | 18 Dec   | Lantern                | Neither            |

| Eligible view | Distinct overdue | Lantern | Reading tools | No project assigned | Open, deadline missing |
| ------------- | ---------------- | ------- | ------------- | ------------------- | ---------------------- |
| Cloud         | 3                | 2       | 1             | 1                   | 1                      |
| Local         | 4                | 2       | 2             | 1                   | 1                      |

The totals differ from the sum of group counts because T2 appears in both projects. T4 falls on the boundary and is excluded. T5 has no known due date. A correct implementation calculates only the requesting audience's result. It never presents a cross-audience comparison to the model. Duplicate a row through paging and the distinct total must hold. Interrupt the read after two pages and the agent must withhold the final total until coverage is established.

## Reproduce the code observations

From the project root on Node 26, run the [offline checks](logseq-agent-probes.mjs).

```sh
node --disable-warning=MODULE_TYPELESS_PACKAGE_JSON docs/research/logseq-agent-probes.mjs
```

The script prints JSON. It uses the repository's in-memory fake CLI, the real reader, the ranking function, graph read tools and the Orchestrator source renderer. It calls read definitions directly, so it does not exercise every downstream review, provider and UI step. Synthetic vector scores isolate ranking behavior. The order of fake property rows is deliberate. Live DB result order may differ.

Compare the output with [the five observed behaviors](../LOGSEQ-AGENT-RESEARCH.md#five-checks-that-changed-the-priorities). Treat these as probes of the current code. After a fix, update the observations and add regression tests for the desired behavior alongside the affected module.

### Focused regression run

For macOS or Linux, use a fresh temporary Codex home and an environment that allows local test listeners.

```sh
CODEX_HOME="$(mktemp -d)" node --test --test-timeout=60000 \
  plugin/test/native-rag-hit-ranking.test.ts plugin/test/native-rag.test.ts \
  plugin/test/sdk-graph-port.test.ts orchestrator/test/panel-note-search.test.ts \
  orchestrator/test/privacy.test.ts orchestrator/test/properties.test.ts \
  orchestrator/test/chat-memory.test.ts orchestrator/test/review-memory.test.ts \
  orchestrator/test/subagent-privacy.test.ts orchestrator/test/turn-traces.test.ts
```

The 21 December 2026 run passed with an isolated home. An earlier run against the default environment produced `ABORT_ERR` in [Codex session enumeration](../../orchestrator/src/providers/codex-cli-provider/codex-session-files.ts) during chat deletion tests. Small synthetic plain and compressed session files did not reproduce that error. Its cause remains unresolved. Keep fake runtime tests isolated from the developer's provider history and test session enumeration separately. This run did not evaluate live Logseq, WebGPU, paid models, or real-user outcomes.
