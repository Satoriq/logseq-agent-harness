# Word search and hybrid ranking

```mermaid
flowchart TD
    G[Active Logseq graph] --> L[Render for a local model]
    G --> C[Render for a cloud model]
    L --> LW[Local BM25F worker in RAM]
    C --> CW[Cloud BM25F worker in RAM]
    LW --> Q[Request uses one authorized ranking]
    CW --> Q
    Q --> B[search_blocks]
    Q --> A[Check live access for each list]
    V[Vector search with similarity threshold] --> A
    A --> F[Combine top matches or fuse ranks]
    F --> K[search_knowledge]
    B --> R[Read live content and check access]
    K --> R
    R --> O[Permitted excerpts and references]
```

## What changes for a search

A query about a kitchen budget can find the amount under a Budget block on the Kitchen page.
The plugin normalizes term frequency separately for each field, combines the weighted frequencies,
then applies saturation and one document-frequency weight per term. An exact heading has priority.
For two to four distinct search stems, a block containing every stem in its own body gets a bonus
equal to the sum of their inverse document frequencies times the body weight. Repetitions count once
for this bonus. Matches in other fields still contribute to BM25F but cannot complete the set.
Use **Plugin settings → BM25 lexical search** to adjust the weights or reset them.
A zero weight removes that field from BM25F scoring. The advanced controls adjust repetition and length normalization.

Hybrid searches check live access before combining results. Only the vector list uses the similarity threshold.
By default, **Reciprocal Rank Fusion** ranks all qualifying BM25F and Gemma candidates together.
Each list contributes 1 / (10 + rank), starting at rank one. A shared block gets both votes and appears once.
Open the chat search icon to limit either list independently. Clear a field or enter 0 for no limit.
Saved numeric limits still apply. Turn fusion off to keep word matches first and append unique vector matches.

Under **Plugin settings → Note search (RAG)**, set **BM25F relevance cutoff** between 0 and 1.
The default 0.70 removes word-only hits below 70% of the highest visible BM25F score for that query.
Use 0 to disable the cutoff. Comparison queries score each reading separately.
Exact headings, phrase matches and hits in the selected vector candidate list are exempt. Removed slots
stay empty. The cutoff is relative, so even a weak best match survives. It applies only to fused hybrid
note searches. Pictures, saved answers and standalone word searches keep their own limits.

## What stays on the computer

Each worker holds its own filtered block text, term dictionary, postings, field lengths and counts.
Special pages such as saved chats are kept in separate page segments. Word search includes them only when
the caller can read them. Other requests exclude their lengths, document counts and postings before scoring.
Hybrid note search leaves chat retrieval to the existing chat-aware vector path.
The plugin keeps graph identifiers for change tracking. It stores only the tuning preferences on disk for this feature.
The vector index renders local and cloud text separately. Each vector records which view may use it.
Identical fragments share one embedding. If a private child changes a public parent's text, each view gets its
own embedding for that parent. The vector worker checks visibility before approximate selection and exact scoring.
Live reads also reject a vector whose hash no longer matches the permitted fragment. Older, unmarked vectors
remain local-only until a rebuild. Rebuilding reuses embeddings for unchanged text.

Changes invalidate indexed search immediately. Ordinary edits are collected for five seconds, then affected
pages and their dependants are refreshed. Policy changes replace both workers. Unresolved edits can require
a fresh scan. A progress card in the open chat can be dismissed and a failed build retried.
Switching graphs or unloading the plugin terminates the workers.

The Orchestrator exchanges references with the plugin and renders the live blocks itself. The model receives no
index, vocabulary or numerical scores. During a worker rebuild, eligible hybrid searches use vector results alone.
Standalone word searches can still use live lookup. Incompatible privacy policies and narrower project or date
scopes use the existing restricted search paths. Word search remains available
without a vector model. The semantic tool still requires a built vector index.
