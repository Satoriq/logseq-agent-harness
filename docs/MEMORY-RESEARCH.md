# Memory research

This comparison records the implementations examined on 16 December 2026. The project kept shared
personal memory in Logseq and added a separate chat archive. See [Orchestrator memory](MEMORY-REFACTORING.md)
for the implementation and [user controls](GUIDE.md#memory-and-saved-chats) for current defaults.

## Claude Code

Sources: the JavaScript inside the installed program (2.1.317, names shortened) and
[the documentation](https://code.claude.com/docs/en/memory).

- **Storage:** `~/.claude/projects/<project>/memory/`, with one file per fact and an index, `MEMORY.md`. Files have a
  type: `user`, `feedback`, `project` or `reference`.
- **In the prompt:** the first 200 lines or 25 KB of the index at session start. Claude opens other files on demand.
- **Saving during a chat:** Claude writes the files itself with its file tools. It is told to check for an existing
  file first, and to skip what the code or CLAUDE.md already says.
- **Background saving:** a helper gets the recent messages and the list of existing memory files. It may only use what
  those messages say, has a small turn budget, can write only in the memory folder, and answers "Nothing to save."
  when there is nothing. It skips a range in which Claude already wrote to memory.
- **Background cleanup** ("auto-dream"): merges memories; the values seen were at least 24 hours and 3 sessions.
- **On or off:** `autoMemoryEnabled` is on by default. Background saving and cleanup depend on switches that Anthropic
  sets from its servers: `tengu_passport_quail`, also `tengu_slate_thimble` for `claude -p`, and `tengu_onyx_plover`
  for cleanup. All three were off on the account tested. A second path, named "laptop extract" in the code, was not
  traced.
- **In Orchestrator chats:** off. The code turns memory off when `--restricted` is set, and the Orchestrator gives Claude no file
  tools. Replacing the system prompt is not the cause.

`claude` and `claude -p` are the same program with the same plan limits. One `claude -p --resume` per message keeps the
whole conversation; keeping the process open would save about 0.25 s per message (measured against a local fake model)
and cost about 230 MB while idle. It wouldn't change the answers.

## Codex

Sources: the public code for the installed version,
[`codex-rs/memories` at 0.177.1](https://github.com/openai/codex/tree/rust-v0.177.1/codex-rs/memories) and
`codex-rs/ext/memories`, and [the documentation](https://developers.openai.com/codex/memories).

- **Saving is a background job, not the chat's model.** It starts when a new session starts.
  1. Phase 1 takes recent chats that have been idle for at least 6 hours (up to 10 days old, 2 per start) and has a
     model summarize each one.
  2. Phase 2 merges the summaries into files under `~/.codex/memories/` (`memories_v2/` on fresh installs) with a
     separate agent that has no network.
- **In the prompt:** a summary in every chat. Codex opens the detailed files when it needs them.
- **Guards:** secrets are redacted, chat text is treated as evidence and never as instructions, and the job is skipped
  when less than 25% of the plan limit is left. Memories unused for 30 days stop being selected.
- **On or off:** off by default.
- **In Orchestrator chats:** off, because of `--ignore-user-config`. **It also can't learn from Orchestrator chats:** phase 1 only
  accepts sessions from the Codex terminal app, VS Code, Atlas and ChatGPT, and the Orchestrator runs `codex exec`. This
  comes from the code and was not observed in a run. Turned on for Orchestrator chats, it could only bring in what Codex
  learned elsewhere.

Since Orchestrator 0.28.114 the Orchestrator's system prompt, memory included, replaces Codex's own through
`model_instructions_file`. On a resumed session Codex sends it again only when it changed.

## Hermes Agent

Source: the code and documentation of [Hermes Agent 1.0.4](https://github.com/NousResearch/hermes-agent/tree/v1.0.4).
It was not run.

- **Storage:** `MEMORY.md` (facts and lessons, 2,200 characters) and `USER.md` (about the user, 1,375 characters).
- **In the prompt:** both files in full, fixed at session start to keep the prompt cache. A new memory appears in the
  next session.
- **Saving during a chat:** a `memory` tool with `add`, `patch` and `remove`. A full file returns an error, and the
  model has to shorten or remove something in the same call. `replace` was dropped because models wiped other facts
  with it.
- **Background check:** every 10 user messages, after the reply, a copy of the agent rereads the chat with only a few
  tools allowed. It can use a cheaper model, which then gets a shorter version of the chat.
  Source: `agent/background_review.py`.
- **Approval:** off by default (`write_approval`). Changes and removals from the background check wait for approval
  even then; only additions are free.
- **Old chats:** all sessions are in SQLite with full-text search, offered as a `session_search` tool.
- **Security:** new memories are scanned for prompt-injection patterns and invisible characters.
- **Claude and Codex:** Hermes normally calls the model directly and runs its own loop, so memory works fully. When it
  runs the Codex program instead, Codex sees the memory but has no `memory` tool; only the background check saves.

## Compared

|                     | AI Memory                   | Claude Code          | Codex             | Hermes             |
| ------------------- | --------------------------- | -------------------- | ----------------- | ------------------ |
| Who saves           | Model in the chat           | Model in the chat    | Background job    | Model in the chat  |
| Background saving   | No                          | Yes, server switch   | Yes, the only way | Yes, on by default |
| Sent with a prompt  | Up to the word budget       | Index                | Summary           | Everything         |
| New memory is used  | Next message                | Next chat or on read | After the job     | Next chat          |
| Approval            | When text came from outside | No                   | No                | Optional           |
| Note privacy filter | Yes                         | No                   | No                | None found         |
| Search in old chats | No                          | Not checked          | Not checked       | Yes                |
