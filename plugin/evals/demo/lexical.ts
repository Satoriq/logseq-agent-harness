import { SdkGraphPort } from '../../../core/src/graph/sdk-graph-port.ts';
import { Policy } from '../../../core/src/policy/privacy-policy.ts';
import { GraphReadCollector } from '../../../core/src/tools/graph-read-rendering.ts';
import { weakWordIds } from '../../src/engine/native-rag/lexical-cutoff.ts';
import { defaults, LexicalIndex, type WordHit } from '../../src/engine/lexical/bm25.ts';
import { visibleFields } from '../../src/engine/lexical/fields.ts';
import { combineResults, reciprocalRankFusion } from '../../src/engine/native-rag/hybrid-results.ts';
import { LogseqRoot } from '../practice/logseq-root.ts';
import { PRACTICE_GRAPH } from '../practice/practice-constants.ts';

/** Only the public fixture UUIDs used for vectors. Keep Logseq's IDs for the index's tie break. */
export async function indexedWords(folder: string, uuids: string[]) {
  const root = new LogseqRoot(folder);
  const db = {
    datascriptQuery: async <T>(query: string, ...inputs: unknown[]) =>
      (await root.query(PRACTICE_GRAPH, query, ...inputs)) as T,
  };
  const reader = new SdkGraphPort({ db, graph: PRACTICE_GRAPH });
  const policy = new Policy({ deny: [], allow: [] });
  const collector = new GraphReadCollector(policy, 'cloud');
  const dependencies = { reader, policy, ensureGraph: async () => {} };
  const index = new LexicalIndex();

  try {
    const nodes = await reader.byUuids(uuids);
    const fields = await visibleFields({ dependencies, collector, banned: [] }, nodes);

    if (fields.length !== uuids.length) {
      throw new Error(`BM25F rendered ${fields.length} of ${uuids.length} fixture blocks`);
    }

    const pages = new Map(nodes.map((node) => [node.id, node.pageId]));

    for (const [id, documents] of Map.groupBy(fields, (d) => pages.get(d.id))) {
      if (!id) throw new Error('Missing page for BM25F fixture');

      index.replace(id, documents);
    }
  } finally {
    await root.stopServer(PRACTICE_GRAPH);
  }

  return (query: string) => index.search({ query, weights: defaults, limit: uuids.length, offset: 0 });
}

export function filteredFusion(words: WordHit[], vectors: string[], limit?: number) {
  const ids = words.map((hit) => hit.uuid);
  const candidates = words.map((hit) => ({ ...hit, lexicalQuery: 'original', exactText: hit.heading || hit.phrase }));
  const weak = weakWordIds(candidates, { lexical: ids, vectors });
  return productionFusion(ids, vectors)
    .slice(0, limit)
    .filter((id) => !weak.has(id));
}

const chunks = (ids: string[]) => ids.map((sourceUuid) => ({ chunk: { sourceUuid }, score: 0 }));

export function combinedIds(words: string[], vectors: string[], quota: number) {
  const first = chunks(words.slice(0, quota));
  const second = chunks(vectors.slice(0, quota));
  return combineResults(first, second).map(({ chunk }) => chunk.sourceUuid);
}

export function productionFusion(words: string[], vectors: string[]) {
  return reciprocalRankFusion(chunks(words), chunks(vectors)).map(({ chunk }) => chunk.sourceUuid);
}
