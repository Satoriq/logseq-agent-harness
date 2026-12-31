# Demo ranking comparison

30 December 2026 · 1,248 queries · 1,226 public fixture blocks · [Method and rerun instructions](README.md#bm25f-and-top-ten-results)

With 200 candidates per list and the requested-search vector threshold, lowering k from 60 to 10 gained 50 top-ten hits with Gemma and 79 with Qwen. The unfused 10+10 list had the most first-place hits. Production settings were unchanged.

This isolates ranking. Vector scores come from cached block embeddings. The panel can change the candidate lists through chunking, multiple query readings, live checks and source diversity. The 749 generated pairs favor lexical matching. Read the other groups separately.

The Logseq row uses the native ranked block search on a fresh index of the Demo copy with semantic search disabled. It keeps only public fixture UUIDs in native order, after Logseq selects its candidates. The plugin adds no scoring. Both model tables repeat the same native run.

Logseq found all 749 generated word pairs within ten results, 40 of 355 original questions and none of the 96 additional questions. All 16 incident identifiers returned their targets when searched alone. These controls are separate from the 1,248 scored queries.

## Five BM25F results plus five Gemma results

For each query, take up to five results from each method and remove duplicate block IDs without refilling either list. That leaves 7.87 distinct results on average. A hit means at least one expected block appears within the cutoff. Counts come from the saved `full-gemma-five` score sheets and the native Logseq baseline.

| Method                          | Word pairs (749) @10 | Harder (499) @10 | All (1,248) @10 | Gain @10 (points) |                   All @5 |
| ------------------------------- | -------------------: | ---------------: | --------------: | ----------------: | -----------------------: |
| Logseq                          |                 100% |            11.0% |     804 (64.4%) |                 — | See native results below |
| BM25                            |                96.5% |            64.7% |   1,046 (83.8%) |             +19.4 |            1,010 (80.9%) |
| BM25F                           |                96.7% |            72.7% |   1,087 (87.1%) |              +3.3 |            1,053 (84.4%) |
| BM25F first, then Gemma (5 + 5) |                96.4% |            89.2% |   1,167 (93.5%) |              +6.4 |            1,077 (86.3%) |
| RRF k=10 (same 5 + 5)           |                96.4% |            89.2% |   1,167 (93.5%) |               0.0 |            1,143 (91.6%) |

Compared with BM25F alone, 5 + 5 gained 93 hits and lost 13. Compared with the old unfused 10 + 10, it gained 57 and lost 15. In that old ordering, Gemma could contribute to the first ten only when BM25F returned fewer than ten blocks.

With 5 + 5 every candidate fits in ten slots. RRF therefore changes only the order. It put a correct block in the first five for 66 more queries overall (+5.3 percentage points). The earlier 94.5% RRF result used a larger pool of ten candidates per method.

## BM25F and Gemma without fusion

Take up to ten BM25F blocks, then append new UUIDs from the first ten Gemma hits. A duplicate uses a slot in both lists. The combined list averaged 15.72 blocks. Applying the requested-search threshold or using the raw Gemma top ten gave identical hit rates.

The first two rows below use the same candidates. Keeping BM25F first gained 184 first-place hits over RRF k=60 but lost 54 top-ten hits. Across the entire list both found at least one answer for 1,197 queries and every required answer for 1,190. The last two rows use larger candidate pools and return up to 20 blocks.

| Method              | First | Top 5 | Top 10 | Top 20 |   MRR | Mean blocks |
| ------------------- | ----: | ----: | -----: | -----: | ----: | ----------: |
| 10 + 10, no RRF     | 72.9% | 86.3% |  90.1% |  95.9% | 0.793 |       15.72 |
| 10 + 10, RRF k=60   | 58.2% | 90.9% |  94.5% |  95.9% | 0.716 |       15.72 |
| 200 + 200, RRF k=60 | 57.9% | 83.6% |  90.9% |  95.0% | 0.694 |       20.00 |
| 200 + 200, RRF k=10 | 58.8% | 89.7% |  94.9% |  96.6% | 0.717 |       20.00 |

On the 355 original questions the unfused list found an answer for 268 within ten results and 323 within twenty. On the 96 additional questions it found 85 and 94 respectively.

## Historical Orchestrator search

The 1,152 common queries exclude one private target and the 96 later additions. The old Orchestrator counted accompanying children and had a different candidate corpus. Use the matched BM25 control below to isolate the change in lexical ranking.

| Method      | Queries | First | Top 5 | Top 10 | Top 10 % |   MRR |
| ----------- | ------: | ----: | ----: | -----: | -------: | ----: |
| before      |    1152 |   799 |  1010 |   1026 |    89.1% | 0.775 |
| bm25f       |    1152 |   882 |   985 |   1019 |    88.5% | 0.808 |
| requested60 |    1152 |   674 |   960 |   1043 |    90.5% | 0.696 |
| requested10 |    1152 |   686 |  1033 |   1091 |    94.7% | 0.720 |

## Gemma

The BM25, vector, rrf10 and rrf60 controls reproduced every saved reciprocal rank from the earlier hybrid run. The table reports hit counts and mean reciprocal rank over at most 20 returned blocks.

| Method      | Queries | First | Top 5 | Top 10 | Top 10 % |   MRR |
| ----------- | ------: | ----: | ----: | -----: | -------: | ----: |
| Logseq      |    1248 |   734 |   803 |    804 |    64.4% | 0.614 |
| bm25        |    1248 |   880 |  1010 |   1046 |    83.8% | 0.752 |
| bm25f       |    1248 |   902 |  1053 |   1087 |    87.1% | 0.778 |
| vector      |    1248 |   572 |   916 |   1016 |    81.4% | 0.582 |
| rrf10       |    1248 |   689 |  1081 |   1168 |    93.6% | 0.687 |
| rrf60       |    1248 |   680 |  1068 |   1161 |    93.0% | 0.677 |
| field10     |    1248 |   729 |  1105 |   1182 |    94.7% | 0.712 |
| field60     |    1248 |   722 |  1093 |   1179 |    94.5% | 0.703 |
| deep60      |    1248 |   722 |  1042 |   1134 |    90.9% | 0.694 |
| combined    |    1248 |   910 |  1077 |   1125 |    90.1% | 0.793 |
| short60     |    1248 |   726 |  1134 |   1179 |    94.5% | 0.716 |
| capped10    |    1248 |   729 |  1105 |   1182 |    94.7% | 0.712 |
| capped60    |    1248 |   722 |  1093 |   1179 |    94.5% | 0.703 |
| requested10 |    1248 |   734 |  1120 |   1184 |    94.9% | 0.717 |
| requested60 |    1248 |   722 |  1043 |   1134 |    90.9% | 0.694 |

### Top-ten hits by query group

| Group           | Queries | Logseq | BM25 | BM25F | Vector | requested60 | requested10 |
| --------------- | ------: | -----: | ---: | ----: | -----: | ----------: | ----------: |
| exact           |      35 |     28 |   35 |    35 |     34 |          35 |          35 |
| meaning         |      74 |      0 |   23 |    23 |     67 |          50 |          62 |
| context         |      37 |      0 |   25 |    31 |     32 |          36 |          37 |
| long            |      47 |      0 |   21 |    35 |     25 |          41 |          40 |
| changed         |      15 |      0 |    7 |    10 |     11 |          13 |          12 |
| compare         |      17 |      8 |   16 |    16 |     16 |          16 |          16 |
| several         |      20 |      3 |   17 |    17 |     20 |          20 |          20 |
| lookalike       |      26 |      0 |   19 |    24 |     23 |          24 |          24 |
| negation        |      15 |      0 |    8 |    11 |     14 |          15 |          15 |
| dates           |      14 |      0 |   12 |    12 |     13 |          13 |          13 |
| request         |      13 |      0 |    7 |    11 |     11 |          12 |          11 |
| messy           |      24 |      1 |   18 |    22 |     23 |          24 |          24 |
| cross-language  |      18 |      0 |    0 |     0 |     11 |           5 |           6 |
| length          |      12 |      4 |   12 |    12 |     12 |          12 |          12 |
| frequency       |      12 |      6 |   12 |    12 |     12 |          12 |          12 |
| codes           |      12 |      1 |   12 |    12 |     12 |          12 |          12 |
| revisions       |      12 |      4 |   12 |    12 |     12 |          12 |          12 |
| generated pairs |     749 |    749 |  723 |   724 |    574 |         691 |         728 |
| paraphrase      |      16 |      0 |    3 |     4 |     14 |          11 |          13 |
| identifier      |      16 |      0 |   16 |    16 |     16 |          16 |          16 |
| translated      |      16 |      0 |    0 |     0 |     16 |          16 |          16 |
| mixed           |      16 |      0 |   16 |    16 |     16 |          16 |          16 |
| two-block       |      16 |      0 |   16 |    16 |     16 |          16 |          16 |
| noisy           |      16 |      0 |   16 |    16 |     16 |          16 |          16 |

## Qwen

The BM25, vector, rrf10 and rrf60 controls reproduced every saved reciprocal rank from the earlier hybrid run. The table reports hit counts and mean reciprocal rank over at most 20 returned blocks.

| Method      | Queries | First | Top 5 | Top 10 | Top 10 % |   MRR |
| ----------- | ------: | ----: | ----: | -----: | -------: | ----: |
| Logseq      |    1248 |   734 |   803 |    804 |    64.4% | 0.614 |
| bm25        |    1248 |   880 |  1010 |   1046 |    83.8% | 0.752 |
| bm25f       |    1248 |   902 |  1053 |   1087 |    87.1% | 0.778 |
| vector      |    1248 |   521 |   820 |    918 |    73.6% | 0.525 |
| rrf10       |    1248 |   653 |  1051 |   1143 |    91.6% | 0.657 |
| rrf60       |    1248 |   645 |  1021 |   1136 |    91.0% | 0.647 |
| field10     |    1248 |   686 |  1075 |   1166 |    93.4% | 0.681 |
| field60     |    1248 |   675 |  1047 |   1161 |    93.0% | 0.670 |
| deep60      |    1248 |   677 |   988 |   1092 |    87.5% | 0.656 |
| short60     |    1248 |   684 |  1091 |   1156 |    92.6% | 0.686 |
| capped10    |    1248 |   685 |  1075 |   1166 |    93.4% | 0.680 |
| capped60    |    1248 |   674 |  1047 |   1161 |    93.0% | 0.669 |
| requested10 |    1248 |   689 |  1084 |   1170 |    93.8% | 0.683 |
| requested60 |    1248 |   673 |   994 |   1091 |    87.4% | 0.655 |

### Top-ten hits by query group

| Group           | Queries | Logseq | BM25 | BM25F | Vector | requested60 | requested10 |
| --------------- | ------: | -----: | ---: | ----: | -----: | ----------: | ----------: |
| exact           |      35 |     28 |   35 |    35 |     32 |          35 |          35 |
| meaning         |      74 |      0 |   23 |    23 |     58 |          45 |          51 |
| context         |      37 |      0 |   25 |    31 |     28 |          35 |          36 |
| long            |      47 |      0 |   21 |    35 |     31 |          39 |          40 |
| changed         |      15 |      0 |    7 |    10 |     11 |          11 |          12 |
| compare         |      17 |      8 |   16 |    16 |     16 |          16 |          16 |
| several         |      20 |      3 |   17 |    17 |     19 |          20 |          20 |
| lookalike       |      26 |      0 |   19 |    24 |     21 |          24 |          25 |
| negation        |      15 |      0 |    8 |    11 |     13 |          15 |          15 |
| dates           |      14 |      0 |   12 |    12 |     13 |          13 |          13 |
| request         |      13 |      0 |    7 |    11 |      9 |          11 |          12 |
| messy           |      24 |      1 |   18 |    22 |     21 |          24 |          24 |
| cross-language  |      18 |      0 |    0 |     0 |      7 |           5 |           6 |
| length          |      12 |      4 |   12 |    12 |     12 |          12 |          12 |
| frequency       |      12 |      6 |   12 |    12 |     12 |          12 |          12 |
| codes           |      12 |      1 |   12 |    12 |     12 |          12 |          12 |
| revisions       |      12 |      4 |   12 |    12 |     12 |          12 |          12 |
| generated pairs |     749 |    749 |  723 |   724 |    500 |         663 |         728 |
| paraphrase      |      16 |      0 |    3 |     4 |     14 |          10 |          12 |
| identifier      |      16 |      0 |   16 |    16 |     16 |          16 |          16 |
| translated      |      16 |      0 |    0 |     0 |     13 |          13 |          13 |
| mixed           |      16 |      0 |   16 |    16 |     16 |          16 |          16 |
| two-block       |      16 |      0 |   16 |    16 |     16 |          16 |          16 |
| noisy           |      16 |      0 |   16 |    16 |     16 |          16 |          16 |
