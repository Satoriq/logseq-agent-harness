import { SCORED_CANDIDATES } from '../../../core/src/contracts/found-notes.ts';
import { NORMAL_SEARCH } from '../../../core/src/contracts/search-settings.ts';
import type { WordHit } from '../../src/engine/lexical/bm25.ts';
import { combinedIds, filteredFusion, productionFusion } from './lexical.ts';
import { SEARCH_MODELS } from '../eval-search.ts';
import type { SearchModelName } from '../eval-search.ts';
import { TEXTS_PER_JOB } from '../evals-constants.ts';
import { LogseqApp } from '../logseq-app.ts';
import { NoteVectors } from '../note-vectors.ts';
import { mean, writeSheet } from '../score-sheet.ts';
import type { SheetItem } from '../score-sheet.ts';
import type { Probe } from './cases.ts';
import { bm25, similarities, normalize, fuse, DEPTH } from './ranking.ts';
import { score } from './score.ts';

const FIVE_POOL = 5;
const SHORT_POOL = 10;
const SMALL_K = 10;
const LARGE_K = 60;
const DIGITS = 3;

async function embed(texts: string[], vectors: NoteVectors) {
  const result: number[][] = [];

  for (let start = 0; start < texts.length; start += TEXTS_PER_JOB) {
    result.push(...(await vectors.embed(texts.slice(start, start + TEXTS_PER_JOB))).map(normalize));
  }

  return result;
}

async function embeddings(model: SearchModelName, documents: Map<string, string>, probes: Probe[]) {
  const app = await LogseqApp.connect();

  try {
    await app.evalGraph();
    const { profile, id } = SEARCH_MODELS[model];
    const vectors = await NoteVectors.open(app, id);

    try {
      const blocks = await embed([...documents.values()].map(profile.document), vectors);
      const queries = await embed(
        probes.map((p) => profile.query(p.query, profile.embedding)),
        vectors,
      );
      console.log(model, blocks.length, 'blocks,', queries.length, 'queries,', vectors.made, 'new embeddings');
      return { blocks: new Map([...documents.keys()].map((key, i) => [key, blocks[i] ?? []])), queries };
    } finally {
      await vectors.close();
    }
  } finally {
    app.close();
  }
}

function summary(method: string, group: string, items: SheetItem[]) {
  const average = (metric: (item: SheetItem) => number) => mean(items.map(metric)).toFixed(DIGITS);
  return {
    method,
    group,
    n: items.length,
    first: average((i) => mean(i.passes)),
    top5: average((i) => i.costs['top 5'] ?? 0),
    top10: average((i) => i.costs['top 10'] ?? 0),
    top20: average((i) => Number((i.costs['reciprocal rank'] ?? 0) >= 1 / DEPTH)),
    recall10: average((i) => i.costs['recall 10'] ?? 0),
    mrr: average((i) => i.costs['reciprocal rank'] ?? 0),
    recall5: average((i) => mean(i.shares)),
    allFound: average((i) => i.costs['all found'] ?? 0),
  };
}

function shortRankings(matches: WordHit[], vectors: string[]) {
  const words = matches.map((hit) => hit.uuid);
  return {
    filteredTenEach: filteredFusion(matches, vectors),
    filteredSix: filteredFusion(matches, vectors, NORMAL_SEARCH.notes),
    filteredTen: filteredFusion(matches, vectors, SHORT_POOL),
    short10: productionFusion(words, vectors),
    short60: fuse([words, vectors], LARGE_K),
  };
}

export async function runHybrid(
  model: SearchModelName,
  {
    documents,
    probes,
    search,
  }: { documents: Map<string, string>; probes: Probe[]; search: (query: string) => WordHit[] },
  about: Record<string, string>,
) {
  const words = bm25(documents);
  const { blocks, queries } = await embeddings(model, documents, probes);
  const results = new Map<string, SheetItem[]>();

  for (const [index, probe] of probes.entries()) {
    const lexical = words(probe.query);
    const hits = similarities(blocks, queries[index] ?? [], blocks.size);
    const candidates = hits.slice(0, SCORED_CANDIDATES).map((hit) => hit.uuid);
    const passing = hits
      .filter((hit) => hit.score >= SEARCH_MODELS[model].profile.minScore.requested)
      .map((hit) => hit.uuid);
    const vector = candidates.slice(0, DEPTH);
    const matches = search(probe.query);
    const requested = passing.slice(0, SCORED_CANDIDATES);
    const current = matches.slice(0, SCORED_CANDIDATES).map((hit) => hit.uuid);
    const bm25f = current.slice(0, DEPTH);
    const lists = [lexical, vector];
    const pool = requested.slice(0, DEPTH);
    const rankings = {
      bm25: lexical,
      vector,
      rrf10: fuse(lists, SMALL_K),
      rrf60: fuse(lists, LARGE_K),
      bm25f,
      field10: productionFusion(bm25f, vector).slice(0, DEPTH),
      field60: fuse([bm25f, vector], LARGE_K),
      fiveCombined: combinedIds(current, requested, FIVE_POOL),
      five10: productionFusion(current.slice(0, FIVE_POOL), requested.slice(0, FIVE_POOL)),
      combined: combinedIds(current, requested, SHORT_POOL),
      combinedRaw: combinedIds(current, candidates, SHORT_POOL),
      filteredDefault: filteredFusion(matches, passing),
      ...shortRankings(matches.slice(0, SHORT_POOL), requested.slice(0, SHORT_POOL)),
      capped60: fuse([bm25f, pool], LARGE_K),
      capped10: productionFusion(bm25f, pool).slice(0, DEPTH),
      requested10: productionFusion(current, requested).slice(0, DEPTH),
      requested60: fuse([current, requested], LARGE_K),
      deep60: fuse([current, candidates], LARGE_K),
    };

    record(results, probe, rankings);
  }

  await report(results, probes, { ...about, model });
}

function record(results: Map<string, SheetItem[]>, probe: Probe, rankings: Record<string, string[]>) {
  for (const [method, ids] of Object.entries(rankings)) {
    const items = results.get(method) ?? [];
    const item = score(probe, ids);
    item.costs.results = ids.length;
    items.push(item);
    results.set(method, items);
  }
}

function poolSize(method: string) {
  if (method === 'filteredDefault') return 'unlimited';
  if (method === 'orchestrator') return 'Orchestrator default';
  if (method === 'logseq') return 'Logseq default';
  if (method === 'fiveCombined' || method === 'five10') return FIVE_POOL;

  if (
    ['filteredTenEach', 'filteredSix', 'filteredTen', 'short10', 'short60', 'combined', 'combinedRaw'].includes(method)
  ) {
    return SHORT_POOL;
  }

  return ['deep60', 'requested60', 'requested10'].includes(method) ? SCORED_CANDIDATES : DEPTH;
}

function resultLimit(method: string) {
  if (method === 'filteredDefault') return 'unlimited';
  if (method === 'filteredSix') return NORMAL_SEARCH.notes;
  if (method === 'filteredTen') return SHORT_POOL;

  return DEPTH;
}

export async function report(results: Map<string, SheetItem[]>, probes: Probe[], about: Record<string, string>) {
  const table = [];

  for (const [method, scores] of results) {
    const items = Object.fromEntries(scores.map((item, i) => [`${probes[i]?.id} ${probes[i]?.query}`, item]));
    await writeSheet(`demo-${method}-${about.label}`, {
      about: {
        ...about,
        method,
        depth: String(resultLimit(method)),
        candidates: String(poolSize(method)),
      },
      isExact: true,
      items,
    });
    const hard = scores.filter((_, i) => probes[i]?.id.startsWith('trial-'));
    table.push(
      summary(method, 'all', scores),
      summary(method, 'new', hard),
      summary(
        method,
        'original questions',
        scores.filter(
          (_, i) =>
            !probes[i]?.id.startsWith('trial-') &&
            !probes[i]?.id.startsWith('contrast-') &&
            scores[i]?.group !== 'generated pairs',
        ),
      ),
    );
    for (const [group, subset] of Map.groupBy(hard, (item) => item.group)) table.push(summary(method, group, subset));
  }

  console.table(table.sort((a, b) => a.group.localeCompare(b.group)));
}
