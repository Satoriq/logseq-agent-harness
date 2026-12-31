# Browser-local engine

Use the [source map](../plugin/src/README.md) for file ownership and the [model guide](GUIDE.md#models)
for installation. The Model menu selects an engine for each chat. The browser-local engine runs in
Logseq without an Orchestrator. Claude, Codex, API providers and Ollama use the Orchestrator.

## What runs in Logseq

- [GPU models](../plugin/src/engine/gpu/native-chat-models-constants.ts) include Qwen3.5 0.8B and 2B
  with image input and Qwen3 0.6B for text. Installation checks files against pinned manifests.
  Chat and indexing share a GPU worker. Voice uses a separate worker so it can release memory independently.
- The [runtime factory](../plugin/src/engine/native-read-only-runtime/) requires a supported DB schema
  and the active graph’s privacy snapshot. Its historical name predates reviewed writes.
  [SDK graph reads](../plugin/src/engine/sdk-graph/) and shared [privacy policy](../core/src/policy/privacy-policy.ts)
  check the active graph and visible data. FileStorage records use graph scopes and Web Locks.
- [Read tools](../plugin/src/engine/read-only/tool-definitions.ts) expose `search_pages` and `get_page`.
  The model receives turn-scoped block handles. [Write registration](../plugin/src/engine/native-read-only-runtime/write-tools.ts)
  depends on available editor ports. Supported actions are `append_blocks`, `update_block`, `create_page`,
  `rename_page`, `remove_pages`, `move_blocks`, `remove_blocks` and `update_tags_and_properties`.
  Each chat change requires a card. Browser-local tools do not inherit Orchestrator auto-approval settings.
- [Browser-local mentions](../plugin/src/engine/native-ai-automation/index.ts) use filtered context
  from the page containing the request and append a plain-text answer. They have no editing tools.
- Browser-local chat has a [small context budget](PROJECT-LIMITS.md#browser-local-models-and-search).
  The tokenizer determines what fits. Switching to the Orchestrator transfers conversation text to another chat.
  Web search, personal memory, connected services and background jobs require the Orchestrator.

## Note search

The index lives in Logseq. [EmbeddingGemma 2](../plugin/src/engine/native-rag/embedding-profiles.ts)
uses separate profiles for notes and pictures. The panel stores vector shards, hashes and block
references. Qwen3 embeddings remain available for evaluation comparisons. They are absent from
the panel’s search settings.

[Past chats](../plugin/src/engine/native-rag/past-chats.ts) on **AI chats memory** are split over two indexes.
Summaries and the user's messages are in the index of notes. The AI's answers have their own, stored beside
it under `rag-chats/`. A search gets either only when it asks for past chats. Without that, the notes index skips
the page before scoring and renders no block of it. With a list of chats it scores only those. The first refresh after a start or a changed setting compares
the whole page. Later ones embed only what changed.

[Automatic retrieval](../plugin/src/engine/automatic-note-search.ts) selects browser-local questions
that benefit from notes. Ordinary Orchestrator chats call `search_knowledge` on demand. The
[panel](../plugin/src/app/orchestrator-note-search.ts) returns references, and the Orchestrator reads the
corresponding live content under the caller’s policy. The helper window has no separate index.

## Compatibility decisions

The earlier direct Ollama transport, native HTTP reader and Orchestrator import commands were retired.
The `engine/ollama/` directory still provides shared types and helpers. Keep API credentials and
process management in the Orchestrator. See the [dated decisions](PLAN.md) for the migration history
and [desktop checks](TESTING.md#desktop-checks) for live verification.
