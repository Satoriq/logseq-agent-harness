# Demo search results

31 December 2026 · 1,248 queries · 1,226 public fixture blocks · [Run all methods](README.md#full-demo-search-comparison)

BM25F with Gemma and RRF k=10 on up to 200 candidates per list found 1,184 answers in the top ten. That is 50 more than k=60. The Qwen gain was 79. BM25F alone gained 41 over the body-only BM25 control.

With the same ten BM25F and ten Gemma candidates, RRF k=10 moved 54 more queries into the top ten overall but cost 183 first-place hits. Both orders covered 1,197 queries across the entire list. All 96 hard queries come from 16 scenarios, so the questions in this group are correlated.

## How to read the results

Each hit column counts queries with at least one correct block by that rank. Recall@10 averages the fraction of required answer groups retrieved per query. MRR averages reciprocal first-hit ranks with zero for misses. All@20 requires every answer group. Scores stop at 20.

The Logseq row uses native ranked block search with semantic search off. All 16 identifier controls passed separately. Orchestrator uses its word tool and includes returned children. Both search the Demo copy before filtering to distinct public fixture IDs. The remaining methods rank just those fixtures. These runs compare rankings with cached block embeddings. Live panel chunking, query variants and source diversity can affect results.

- `bm25` is the body-only benchmark. `bm25f` uses the plugin index with default field weights. `vector` uses cosine similarity alone.
- `combined` takes ten BM25F hits first and appends new IDs from ten vector hits without refilling duplicates. `combinedRaw` removes the vector threshold.
- A numeric suffix gives the RRF constant. `short`, `capped` and `requested` use BM25F and the requested-search vector threshold with respective per-list limits of 10, 20 and 200.
- Without a threshold, `field` uses BM25F with 20 candidates per list and `deep` uses 200. The `rrf` rows pair body-only BM25 with 20 vector candidates and 20 lexical candidates.

## All queries

| Method            | First | Top 5 | Top 10 | Top 10 % | Top 20 | Recall@10 |   MRR | All@20 |
| ----------------- | ----: | ----: | -----: | -------: | -----: | --------: | ----: | -----: |
| logseq            |   734 |   803 |    804 |    64.4% |    804 |     64.3% | 0.614 |    801 |
| orchestrator      |   812 |  1059 |   1076 |    86.2% |   1090 |     85.6% | 0.738 |   1075 |
| bm25              |   880 |  1010 |   1046 |    83.8% |   1077 |     83.2% | 0.752 |   1065 |
| bm25f             |   902 |  1053 |   1087 |    87.1% |   1115 |     86.5% | 0.778 |   1108 |
| Gemma vector      |   572 |   916 |   1016 |    81.4% |   1082 |     80.9% | 0.582 |   1076 |
| Gemma combined    |   910 |  1077 |   1125 |    90.1% |   1197 |     89.6% | 0.793 |   1190 |
| Gemma combinedRaw |   910 |  1077 |   1125 |    90.1% |   1197 |     89.6% | 0.793 |   1190 |
| Gemma short10     |   727 |  1134 |   1179 |    94.5% |   1197 |     94.1% | 0.717 |   1190 |
| Gemma short60     |   726 |  1134 |   1179 |    94.5% |   1197 |     94.1% | 0.716 |   1190 |
| Gemma capped10    |   729 |  1105 |   1182 |    94.7% |   1202 |     94.5% | 0.712 |   1197 |
| Gemma capped60    |   722 |  1093 |   1179 |    94.5% |   1202 |     94.2% | 0.703 |   1197 |
| Gemma requested10 |   734 |  1120 |   1184 |    94.9% |   1206 |     94.6% | 0.717 |   1201 |
| Gemma requested60 |   722 |  1043 |   1134 |    90.9% |   1186 |     90.6% | 0.694 |   1181 |
| Gemma field10     |   729 |  1105 |   1182 |    94.7% |   1202 |     94.5% | 0.712 |   1197 |
| Gemma field60     |   722 |  1093 |   1179 |    94.5% |   1202 |     94.2% | 0.703 |   1197 |
| Gemma deep60      |   722 |  1042 |   1134 |    90.9% |   1186 |     90.6% | 0.694 |   1181 |
| Gemma rrf10       |   689 |  1081 |   1168 |    93.6% |   1192 |     93.1% | 0.687 |   1186 |
| Gemma rrf60       |   680 |  1068 |   1161 |    93.0% |   1192 |     92.6% | 0.677 |   1186 |
| Qwen vector       |   521 |   820 |    918 |    73.6% |   1013 |     73.1% | 0.525 |   1002 |
| Qwen combined     |   907 |  1071 |   1115 |    89.3% |   1180 |     88.8% | 0.789 |   1171 |
| Qwen combinedRaw  |   907 |  1071 |   1115 |    89.3% |   1180 |     88.8% | 0.789 |   1171 |
| Qwen short10      |   687 |  1091 |   1156 |    92.6% |   1180 |     92.2% | 0.688 |   1171 |
| Qwen short60      |   684 |  1091 |   1156 |    92.6% |   1180 |     92.2% | 0.686 |   1171 |
| Qwen capped10     |   685 |  1075 |   1166 |    93.4% |   1188 |     93.1% | 0.680 |   1184 |
| Qwen capped60     |   674 |  1047 |   1161 |    93.0% |   1188 |     92.7% | 0.669 |   1184 |
| Qwen requested10  |   689 |  1084 |   1170 |    93.8% |   1195 |     93.4% | 0.683 |   1190 |
| Qwen requested60  |   673 |   994 |   1091 |    87.4% |   1177 |     87.1% | 0.655 |   1170 |
| Qwen field10      |   686 |  1075 |   1166 |    93.4% |   1188 |     93.1% | 0.681 |   1183 |
| Qwen field60      |   675 |  1047 |   1161 |    93.0% |   1188 |     92.7% | 0.670 |   1183 |
| Qwen deep60       |   677 |   988 |   1092 |    87.5% |   1168 |     87.2% | 0.656 |   1158 |
| Qwen rrf10        |   653 |  1051 |   1143 |    91.6% |   1173 |     91.1% | 0.657 |   1165 |
| Qwen rrf60        |   645 |  1021 |   1136 |    91.0% |   1173 |     90.6% | 0.647 |   1165 |

## Top-ten hits by query set

| Method                  | Non-generated (499) | Original (355) | Contrast (48) | Hard (96) | Generated pairs (749) |
| ----------------------- | ------------------: | -------------: | ------------: | --------: | --------------------: |
| logseq                  |                  55 |             40 |            15 |         0 |                   749 |
| orchestrator            |                 328 |            227 |            48 |        53 |                   748 |
| bm25                    |                 323 |            208 |            48 |        67 |                   723 |
| bm25f                   |                 363 |            247 |            48 |        68 |                   724 |
| Gemma vector            |                 442 |            300 |            48 |        94 |                   574 |
| Gemma combined          |                 401 |            268 |            48 |        85 |                   724 |
| Gemma combinedRaw       |                 401 |            268 |            48 |        85 |                   724 |
| Gemma short10           |                 455 |            314 |            48 |        93 |                   724 |
| Gemma short60           |                 455 |            314 |            48 |        93 |                   724 |
| Gemma capped10          |                 456 |            315 |            48 |        93 |                   726 |
| Gemma capped60          |                 456 |            315 |            48 |        93 |                   723 |
| Gemma requested10       |                 456 |            315 |            48 |        93 |                   728 |
| Gemma requested60       |                 443 |            304 |            48 |        91 |                   691 |
| Gemma field10           |                 456 |            315 |            48 |        93 |                   726 |
| Gemma field60           |                 456 |            315 |            48 |        93 |                   723 |
| Gemma deep60            |                 443 |            304 |            48 |        91 |                   691 |
| Gemma rrf10             |                 443 |            302 |            48 |        93 |                   725 |
| Gemma rrf60             |                 440 |            299 |            48 |        93 |                   721 |
| Qwen vector             |                 418 |            279 |            48 |        91 |                   500 |
| Qwen combined           |                 391 |            262 |            48 |        81 |                   724 |
| Qwen combinedRaw        |                 391 |            262 |            48 |        81 |                   724 |
| Qwen short10            |                 435 |            299 |            48 |        88 |                   721 |
| Qwen short60            |                 435 |            299 |            48 |        88 |                   721 |
| Qwen capped10           |                 441 |            304 |            48 |        89 |                   725 |
| Qwen capped60           |                 439 |            302 |            48 |        89 |                   722 |
| Qwen requested10        |                 442 |            305 |            48 |        89 |                   728 |
| Qwen requested60        |                 428 |            293 |            48 |        87 |                   663 |
| Qwen field10            |                 441 |            304 |            48 |        89 |                   725 |
| Qwen field60            |                 439 |            302 |            48 |        89 |                   722 |
| Qwen deep60             |                 427 |            293 |            48 |        86 |                   665 |
| Qwen rrf10              |                 418 |            282 |            48 |        88 |                   725 |
| Qwen rrf60              |                 416 |            280 |            48 |        88 |                   720 |
| Gemma 70% 10+10 RRF     |                   — |              — |             — |        93 |                     — |
| Gemma 30%               |                   — |              — |             — |        85 |                     — |
| Gemma 30% + Luna Low    |                   — |              — |             — |        93 |                     — |
| Gemma 30% + Luna Medium |                 476 |            334 |            48 |        94 |                     — |

### GPT-6 Luna Medium on the 499 harder searches

The screenshot baseline used ten BM25F and ten EmbeddingGemma candidates with RRF k=10. Replaying the earlier BM25F scoring without the full-body bonus and Gemma at 0.62 matched all 499 saved first-hit ranks and list lengths. With today's BM25F bonus and Gemma at 0.69, the same 10+10 fusion scored 458/499 (91.8%).

The filter received all qualifying public notes for every query, including lists shorter than ten. BM25F used the 30% relative cutoff with exact-match exemptions. Gemma independently kept hits at 0.69 or above. Lexical hits came first, followed by unique semantic hits, without RRF or list limits. Luna selected IDs and retained notes stayed in their original order.

| Method                 | Top-ten hits | Hit rate | Full context tokens | First ten only |
| ---------------------- | -----------: | -------: | ------------------: | -------------: |
| Screenshot 10+10 RRF   |      455/499 |    91.2% |             225,673 |        148,031 |
| Uncapped before review |      407/499 |    81.6% |             507,564 |        125,963 |
| Uncapped + Luna Medium |      476/499 |    95.4% |              42,510 |         41,567 |

Luna gained 28 hits and lost 7 against the screenshot. Downstream context fell 81.2% for full lists and 71.9% when both outputs were limited to ten. Counts use Gemma 4 tokenization of numbered excerpts. The 499 successful reviewer calls separately reported 6,989,322 input tokens (5,703,296 cached) and 5,197 output tokens. [Per-query scores](luna-medium-499.csv) use rank zero for misses. The threshold10 columns simulate skipping review below ten sources.

## Top-ten hits on the hard queries

| Method               | identifier (16) | mixed (16) | noisy (16) | paraphrase (16) | translated (16) | two-block (16) |
| -------------------- | --------------: | ---------: | ---------: | --------------: | --------------: | -------------: |
| logseq               |               0 |          0 |          0 |               0 |               0 |              0 |
| orchestrator         |              11 |         15 |          9 |               3 |               0 |             15 |
| bm25                 |              16 |         16 |         16 |               3 |               0 |             16 |
| bm25f                |              16 |         16 |         16 |               4 |               0 |             16 |
| Gemma vector         |              16 |         16 |         16 |              14 |              16 |             16 |
| Gemma combined       |              16 |         16 |         16 |               8 |              13 |             16 |
| Gemma combinedRaw    |              16 |         16 |         16 |               8 |              13 |             16 |
| Gemma short10        |              16 |         16 |         16 |              13 |              16 |             16 |
| Gemma short60        |              16 |         16 |         16 |              13 |              16 |             16 |
| Gemma capped10       |              16 |         16 |         16 |              13 |              16 |             16 |
| Gemma capped60       |              16 |         16 |         16 |              13 |              16 |             16 |
| Gemma requested10    |              16 |         16 |         16 |              13 |              16 |             16 |
| Gemma requested60    |              16 |         16 |         16 |              11 |              16 |             16 |
| Gemma field10        |              16 |         16 |         16 |              13 |              16 |             16 |
| Gemma field60        |              16 |         16 |         16 |              13 |              16 |             16 |
| Gemma deep60         |              16 |         16 |         16 |              11 |              16 |             16 |
| Gemma rrf10          |              16 |         16 |         16 |              13 |              16 |             16 |
| Gemma rrf60          |              16 |         16 |         16 |              13 |              16 |             16 |
| Qwen vector          |              16 |         16 |         16 |              14 |              13 |             16 |
| Qwen combined        |              16 |         16 |         16 |               7 |              10 |             16 |
| Qwen combinedRaw     |              16 |         16 |         16 |               7 |              10 |             16 |
| Qwen short10         |              16 |         16 |         16 |              12 |              12 |             16 |
| Qwen short60         |              16 |         16 |         16 |              12 |              12 |             16 |
| Qwen capped10        |              16 |         16 |         16 |              12 |              13 |             16 |
| Qwen capped60        |              16 |         16 |         16 |              12 |              13 |             16 |
| Qwen requested10     |              16 |         16 |         16 |              12 |              13 |             16 |
| Qwen requested60     |              16 |         16 |         16 |              10 |              13 |             16 |
| Qwen field10         |              16 |         16 |         16 |              12 |              13 |             16 |
| Qwen field60         |              16 |         16 |         16 |              12 |              13 |             16 |
| Qwen deep60          |              16 |         16 |         16 |               9 |              13 |             16 |
| Qwen rrf10           |              16 |         16 |         16 |              12 |              12 |             16 |
| Qwen rrf60           |              16 |         16 |         16 |              12 |              12 |             16 |
| Gemma 70% 10+10 RRF  |              16 |         16 |         16 |              13 |              16 |             16 |
| Gemma 30%            |              16 |         16 |         16 |               8 |              13 |             16 |
| Gemma 30% + Luna Low |              16 |         16 |         16 |              13 |              16 |             16 |

## Relevance filtering on all 96 hard queries

| Method               | Complete evidence | Top-ten hits | Total context tokens | Mean per query |
| -------------------- | ----------------: | -----------: | -------------------: | -------------: |
| Gemma 70% 10+10 RRF  |     94/96 (97.9%) |           93 |               20,309 |          211.6 |
| Gemma 30%            |     94/96 (97.9%) |           85 |               61,770 |          643.4 |
| Gemma 30% + Luna Low |     93/96 (96.9%) |           93 |                7,579 |           78.9 |

GPT-6 Luna at low reasoning reduced downstream context by 62.7% versus 10+10 RRF and 87.7% versus unfiltered 30%. It reviewed 59 searches with at least ten sources. The other 37 passed through unchanged. The filter dropped the required garden paraphrase source. Both retrieval configurations already missed the museum and train paraphrases.

The benchmark used cached EmbeddingGemma vectors at 0.69. Percentages in method names are BM25F cutoffs. The baseline used RRF k=10. The 30% runs applied the cutoff explicitly and appended unique vector hits after lexical hits without RRF or quotas. Dashes mark untested sets.

Complete evidence requires every expected group anywhere in the returned list. A top-ten hit needs one expected source in the first ten. These metrics measure retrieval only. Context counts use the Gemma 4 tokenizer on numbered excerpts and exclude reviewer calls. [Per-query results and reviewer usage](luna-hard96.csv)

## Earlier Orchestrator run

The earlier run predates the 96 hard questions and used a different fixture corpus. These counts use only the 1,152 shared queries.

| Method                  | First | Top 5 | Top 10 | Top 20 |
| ----------------------- | ----: | ----: | -----: | -----: |
| Historical Orchestrator |   799 |  1010 |   1026 |   1038 |
| orchestrator            |   794 |  1008 |   1023 |   1036 |
| logseq                  |   734 |   803 |    804 |    804 |
| bm25                    |   861 |   945 |    979 |   1010 |
| bm25f                   |   882 |   985 |   1019 |   1046 |
| Gemma combined          |   886 |   996 |   1040 |   1103 |
| Gemma requested10       |   686 |  1033 |   1091 |   1112 |
| Qwen combined           |   886 |   994 |   1034 |   1089 |
| Qwen requested10        |   647 |  1002 |   1081 |   1104 |

All 34 current score sheets matched on query IDs, Demo snapshot, fixtures, program and checks. Both models produced identical lexical controls. The two RRF settings on the short lists preserved per-query result counts, hit coverage and complete-answer coverage across the full list.
