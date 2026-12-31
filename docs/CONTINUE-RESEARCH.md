# Loops that work until a task is done

Research from 29 December 2026 for [Continue mode](GUIDE.md#continue-mode), Orchestrator 0.28.217. It answers one question:
what should happen between two answers, so that a long request gets finished and not only reported as finished?

## What was compared

| Approach                                                                                                              | Between two rounds                                                                        | Who decides that it is done                                                                                                                                 |
| --------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------- |
| [Ralph loop](https://ghuntley.com/ralph/)                                                                             | The session is thrown away. A plan file and the code carry the state. One task per round. | Tests, and the person who watches                                                                                                                           |
| [Claude Code `/goal`](https://code.claude.com/docs/en/goal)                                                           | The session stays. The evaluator’s reason guides the next round.                          | A separate evaluator that reads the transcript                                                                                                              |
| [Codex goal mode](https://github.com/openai/codex/blob/main/codex-rs/ext/goal/templates/goals/continuation.md)        | The session stays. The prompt asks for evidence for each requirement.                     | The working model                                                                                                                                           |
| [Anthropic’s long-running harness](https://www.anthropic.com/engineering/effective-harnesses-for-long-running-agents) | A new session reads a progress file and a feature list with a pass mark for each item.    | The feature list. A [later version](https://www.anthropic.com/engineering/harness-design-long-running-apps) adds a separate evaluator and drops the resets. |

## What the measurements say

**A new session on every round solved the fewest tasks.** [LoopsBench](https://arxiv.org/html/2608.00267) reports these
shares of solved tasks. The approaches differ in more than the session, as its authors note, so this is a hint and not proof.

| Approach                 | Solved | Regressions per run |
| ------------------------ | ------ | ------------------- |
| Ralph                    | 7.84%  | 0.17                |
| Claude Code goal mode    | 17.65% | 0.13                |
| Codex goal mode          | 20.59% | 0.34                |
| Claude dynamic workflows | 24.11% | 0.36                |

**A check that reads only the transcript believes the model.** In
[a study of stagnation](https://arxiv.org/abs/2607.25152) the agent reported progress in all 54 rounds, and 56% of them
had none or made things worse. A stronger model as the judge did not fix that. Facts from outside the conversation did.

## What Continue does with it

| Decision                                                          | Reason                                                                                      |
| ----------------------------------------------------------------- | ------------------------------------------------------------------------------------------- |
| Keep the session from one attempt to the next                     | It holds what was read and tried, and the measured loops that keep it did better.           |
| Start a new session every second time in a row that work is stuck | This is the useful part of Ralph: failed attempts leave the context.                        |
| Give the check counts that the Orchestrator recorded                    | The model can’t make up an applied change. Only tool names and numbers go in, no note text. |
| Keep a checklist, where an open item outranks “done”              | The same idea as the pass marks. It also shows whether a round ticked anything new.         |
| Let the user choose a checker from the other provider             | The model that wrote an answer is not its only judge. It is no proof: see the study above.  |
| Put the open items into the next attempt                          | The evaluator’s reason guides the next round, as in `/goal`.                                |
| Wait out limits and outages, and save the wait                    | A restart of the Orchestrator must not lose hours of waiting.                                     |

**Left out on purpose**

- **A plan file in the graph.** It would add blocks to the user’s notes. The checklist stays with the chat, and is deleted
  when the run ends.
- **Tests as the judge.** Notes have none. The recorded changes are the nearest thing.
- **A cap on rounds or on time without progress.** The user decided against both. A stuck run warns, waits longer each time
  and goes on until **Stop**.

## What is still weak

- The check cannot open the graph. It knows that three changes were applied, not that the right text is in them. A check
  with read-only tools could compare the notes themselves. It would cost more tokens, and has to follow the privacy rules
  of the provider that runs it.
- Nothing here was measured on real requests with real limits. The tests use fake providers.
