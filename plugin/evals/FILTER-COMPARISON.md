# Measuring the relevance filter

Filter is on by default for Normal, Kraken and custom modes. Open **Search → Filter agent → Edit prompt** to change the shared selection instructions. Save an empty prompt to restore the default. The Orchestrator always appends the required JSON output format. A combined search triggers Filter at 10 or more unique visible sources by default. The initial thresholds are 0.69 for Gemma and 30% for BM25F. A value of 0 reviews every nonempty search. Existing cutoffs, search limits, and the tool text budget still apply before counting. Each search is independent. The filter does not affect automatic attachments, standalone word search, unattended jobs or connected apps.

The separate relevance filter starts with Claude Haiku 5.5 for Claude CLI and Claude API chats, or GPT-6 Luna for Codex and OpenAI API chats. Both start at medium effort. In the Search icon menu, use **Filter agent → Filter model** and **Filter effort** to change either independently of the main chat. Switching between Normal and Kraken preserves both selections. Other providers retain the Claude API default. Saved chat settings and custom modes keep their chosen reviewer. Choose an available model in the dialog. When a chat turn starts, the selected Claude CLI or Codex CLI prepares an isolated, tool-free Filter worker in parallel with the main turn. No question or notes go to the worker before the threshold is crossed. Codex keeps one server with separate temporary threads. Claude prepares a spare process for the next question. API models and Ollama use their usual completion path. A local chat can only use a local reviewer. If the filter uses a different cloud provider from the chat, the Orchestrator asks once per turn before sharing content. The provider gets the query, recent chat text and numbered rendered excerpts. The last eight messages supply up to 4,000 characters of earlier conversation and up to 4,000 of the latest message. Large searches can require multiple paid calls. The reviewer has no search or edit tools. The chat gets original sources in rank order with fresh citation numbers. A valid empty selection means no matches. A failure uses the original search results with a notice. Cancellation and changed privacy rules stop the read.

## Paired answer test

Use two saved agent run arrays in the format defined by AgentRun in agent/agent-scores.ts. Collect ordinary chat answers in fresh chats, once with the switch off and once on. Keep the graph, answer model, effort, question, previous messages, retrieval settings and repetition numbers fixed. Use a local model for both roles for local-only tests. Check the kept-count notices to distinguish actual filtering from failures and below-threshold searches. The existing Claude agent runner makes cloud calls and does not create this pair automatically.

Run the offline comparison from the repository root.

```sh
node plugin/evals/compare-filter.ts hard before.json after.json
```

Choose basic, deep or hard. The report pairs ordinary chat runs by question ID and attempt. It rejects missing or duplicate pairs and counts errors as failures. Inspect gains and losses individually. Compare fully correct answers, fact scores with penalties for known wrong claims, missing expected notes, unique blocks from combined search, leaks and elapsed time. Check unsupported claims and citation accuracy manually. The fact matcher cannot judge arbitrary paraphrases. Search block counts exclude the reviewer's input and do not measure total cost.

The Demo retrieval probes test whether the expected sources survived. They do not establish whether a final answer used them correctly. The answer comparison uses the separate agent question sets with expected facts.
