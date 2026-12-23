# Current improvements

## Research skills

Open **+ → Skills**, check up to three skills and choose **Done**. Searching preserves your checked items. Uncheck a row or remove its chip to drop it from the next message. Bundled skills work even without an AI skills page. Your own skills stay editable in Logseq and appear first. Skills guide one message and use the tools already available to that model.

| Skill                         | What to ask                                        | Expected result                                                                                                                                         |
| ----------------------------- | -------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Analogical search             | Where else have we solved this kind of bottleneck? | An explanation of the shared constraint, a transferable idea, where it breaks down and a small test.                                                    |
| Investigate this page         | What changed on the open project page?             | A review of the supplied or named page, relevant backlinks, dated decisions, contradictions and open questions. If the page is unclear, the agent asks. |
| Evidence-backed investigation | Which observations support the redesign?           | Claims with nearby links to Logseq blocks, pages or authorized web sources, plus contrary evidence and gaps.                                            |
| Competing mechanisms          | Why did throughput fall?                           | Rival explanations, their different predictions and the observation most likely to separate them.                                                       |
| Experiment design             | How can I distinguish those explanations cheaply?  | A pilot with a baseline, comparison, measurement, confounders, stopping conditions and a decision rule.                                                 |

For a discovery workflow, combine **Analogical search** and **Competing mechanisms**. Follow up with **Experiment design** on the most promising explanation.

## Search

| Improvement                 | Effort     | Value                    |
| --------------------------- | ---------- | ------------------------ |
| Source diversity            | Low        | High                     |
| On-demand analogical search | Low–medium | Very high for creativity |

| Area             | Earlier behavior                                | Current approach                                                                                                                                                                                           |
| ---------------- | ----------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Temporal search  | Dates, journals and limited date filtering      | Select a period and date field. The agent compares periods, orders observations and distinguishes event dates from edit dates.                                                                             |
| Semantic search  | One embedding query for similar meanings        | Keep the whole question and separately search both sides of explicit comparisons such as “launch vs budget”. Merge results by block. The agent can try other interpretations when a question is ambiguous. |
| Source diversity | The highest ranked matches can repeat one page. | Keep the best result and reduce the rank of repeated pages and overlapping wording. Only live, privacy-filtered matches qualify. No random pages are added.                                                |

**Settings → Source diversity** is on by default. Turn it off to keep the original ranking of matches. The toggle does not change permissions or require rebuilding the index.

## Editable scope

Open **Context → Note search scope**. Choose all notes, non-journal pages, journals or tasks. Set either or both inclusive dates using creation time, last edit or journal day. Projects is empty and disabled for now. Reset scope to clear the filters.

The filter belongs to the current tab and appears in the outgoing question. It narrows indexed matches and supported graph searches. It applies to the matching record. Related child text can still provide context. History, pinned blocks, explicitly attached pages and direct reads are separate. Use privacy settings to restrict access.

For example, ask “Which battery tests did we revise in February?” The agent can call `search_blocks` with `query="battery"`, `date_field="updated"`, `from="2026-02-01"` and `to="2026-02-28"`. This finds February edits. It takes evidence from the text to conclude when the tests actually ran. Tool dates further narrow the chosen scope.

## Coverage and verification

- Follow **Next offset** for further visible results. If a response was cut short, repeat the same offset with a smaller batch before continuing. Ranked note search gives examples and cannot establish exact totals.
- A property match after holder 500 is reachable. Task results can continue past the first 50. Only pages of selected block hits need child lookups. Multiple found notes on one page reuse its read within the same Bridge render.
- A reply can cite an automatically supplied note as `[N1]`. The panel resolves that marker against the sources of that reply. Missing markers stay plain text. Tool evidence can use `((uuid))` or `[[Page]]`. Web links open on click. A link lets you check the claim yourself. It does not prove the interpretation.
- For future aggregation, graph extraction, and deeper search, see the [backlog](FUTUTE-IMPROVEMENTS.MD).
