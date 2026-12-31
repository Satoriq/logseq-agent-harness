# Orchestrator memory and saved conversations

[User settings](GUIDE.md#memory-and-saved-chats) · [Original research](MEMORY-RESEARCH.md) ·
[Desktop checks](TESTING.md#projects-skills-and-memory)

## Two graph pages

| Page                | Source and behavior                                                                                                                                                                                                                                              |
| ------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **AI Memory**       | Personal facts grouped by topic. The [page reader](../core/src/memory/memory-page.ts) prepares the budgeted context. `read_memory` can open topics. `remember` and `forget` use the [memory tools](../orchestrator/src/tools/graph-write-tools/memory-tools.ts). |
| **AI chats memory** | Finished Orchestrator chats, each with a description, summary and transcript, plus the **What was covered** topic overview. The [archive](../orchestrator/src/memory/chat-memory/graph.ts) uses inert text.                                                      |

The archive stores message text and file names. The original chat store holds the conversation
independently. Turning off automatic memory context changes what goes in the prompt. To stop
background archiving and related suggestions, turn off **both** saving options.

## Archive lifecycle

1. [ChatMemory](../orchestrator/src/memory/chat-memory/index.ts) tracks new Orchestrator chat turns by graph.
   The first switch to another chat on the same graph can trigger an early save. Later updates wait
   for 30 minutes of inactivity. Echo and special-mode turns are excluded.
2. [Conversation classification](../orchestrator/src/memory/chat-memory/state.ts) treats any local
   participation as local. [Defaults](../core/src/contracts/chat-memory.ts) enable saving cloud-only
   chats and disable saving local and mixed chats. Opting in can expose local material to cloud models.
   A fixed summarizer may receive conversations from other providers.
3. The [save path](../orchestrator/src/memory/chat-memory/save-ended-chat.ts) generates the summary,
   updates the archive and proposes changes. It requires the correct writable graph. A banned
   word can block a save or remove an older copy. [Warnings](../orchestrator/src/memory/chat-memory/unsaved-chats.ts)
   identify affected chats without repeating a blocked title.
4. [Past-chat tools](../orchestrator/src/memory/past-chats-tools.ts) list saved chats by recency or topic,
   then read summaries or a transcript. General app reads exclude both memory pages. The dedicated
   project chat tool checks membership and the project’s **Saved chats** setting, enabled by default.
5. Deleting a chat follows **Delete the saved copy with the chat**. A retained archive stays
   searchable. It no longer generates suggestions from the deleted chat. Disabling future saves
   or uninstalling the plugin leaves graph pages in place.

## Review and recovery

- Eligible in-chat personal memory additions and edits can save automatically with Undo.
  Deletions, [manual review](../orchestrator/src/memory/review-memory.ts) suggestions, background
  suggestions and compaction require review. Closing a suggestion leaves it pending.
- `/review-memory` uses a separate model call on visible user messages and the allowed memory
  excerpt. It can suggest additions. Check the supporting quote before accepting.
- The default compaction threshold is 2,000 words. The proposal aims for 1,500 words.
  Keep `chat-memory.json`, `memory-suggestions.json` and `memory-backup.json` private. They
  contain progress, pending changes and backup data under the [Orchestrator data directory](HANDOFF.md#configuration-and-storage).
- Verify changes with `node --test orchestrator/test/chat-memory.test.ts orchestrator/test/review-memory.test.ts orchestrator/test/project-chats.test.ts`
  and `npm run test:privacy`.
