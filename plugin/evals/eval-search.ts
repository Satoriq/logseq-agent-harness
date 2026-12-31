/** Note search as in the plugin, over the example notes in the test copy of Logseq. */
import { AsyncLocalStorage } from 'node:async_hooks';
import { SdkGraphPort } from '../../core/src/graph/sdk-graph-port.ts';
import type { SdkDatabase } from '../../core/src/graph/sdk-graph-port.ts';
import { Policy } from '../../core/src/policy/privacy-policy.ts';
import { NATIVE_RAG_EMBEDDING_MODEL } from '../src/engine/gpu/native-models.ts';
import { PICTURE_EMBEDDING_MODEL } from '../src/engine/gpu/search-models.ts';
import { GEMMA_NOTES_PROFILE, NativeRag, QWEN_NOTES_PROFILE } from '../src/engine/native-rag.ts';
import { inProcessRagVectorStore } from '../src/engine/native-rag/vector-store.ts';
import type { RagVectorHit, RagVectorStorePort } from '../src/engine/native-rag/vector-store.ts';
import type { FileStorageLike } from '../src/engine/storage/index.ts';
import { DEFAULT_NOTE_PIECE_SIZE } from '../src/settings/plugin-settings-schema/note-piece-settings-constants.ts';
import type { AnswerNote, EvalAnswer } from './eval-questions.ts';
import { EVAL_ERROR, SCORE_DECIMALS, TEXTS_PER_JOB } from './evals-constants.ts';
import type { LogseqApp } from './logseq-app.ts';
import { NoteVectors } from './note-vectors.ts';

export const SEARCH_MODELS = {
  qwen: { id: NATIVE_RAG_EMBEDDING_MODEL.id, profile: QWEN_NOTES_PROFILE },
  gemma: { id: PICTURE_EMBEDDING_MODEL.id, profile: GEMMA_NOTES_PROFILE },
} as const;

/** The privacy view of Claude, Codex and the API models. */
export const LOCALITY = 'cloud';
const NO_RULES = { deny: [], allow: [] };

export type SearchModelName = keyof typeof SEARCH_MODELS;
export type SearchParts = {
  graphName: string;
  graph: SdkGraphPort;
  vectors: NoteVectors;
  model: SearchModelName;
  /** Characters in one extra piece of a long note; the recommended size when left out. */
  pieceSize?: number;
  /** Fails when another graph is open by now. */
  ensureGraph: () => Promise<void>;
};
/** Notes with everything under them, as both kinds of example notes have them. */
type NestedNote = { uuid: string; children: readonly NestedNote[] };
export type SearchPage = { blocks: readonly NestedNote[] };
export type EvalSearch = { rag: NativeRag; hits: RecordedHits };

export function isSearchModel(name: string): name is SearchModelName {
  return Object.hasOwn(SEARCH_MODELS, name);
}

/** Keeps the scores behind each question, to explain a note that was missed. */
export class RecordedHits {
  readonly #scoresOfQuestion = new AsyncLocalStorage<Map<string, number>>();

  /** Runs one question. Others can run at the same time without mixing their scores. */
  during<Result>(question: () => Promise<Result>): Promise<Result> {
    return this.#scoresOfQuestion.run(new Map(), question);
  }

  get #scores(): Map<string, number> {
    return this.#scoresOfQuestion.getStore() ?? new Map();
  }

  record(hits: readonly RagVectorHit[]): void {
    const scores = this.#scores;
    for (const { uuid, score } of hits) scores.set(uuid, Math.max(score, scores.get(uuid) ?? score));
  }

  /** Why search gave none of the notes that say this: the one that came closest tells the most. */
  explain(answer: EvalAnswer, minScore: number): string {
    const scoreOf = ({ block }: AnswerNote): number => this.#scores.get(block.uuid) ?? Number.NEGATIVE_INFINITY;
    const [closest] = [...answer].sort((first, second) => scoreOf(second) - scoreOf(first));
    const key = `^${closest?.block.key}`;
    const score = closest && this.#scores.get(closest.block.uuid);
    if (score === undefined) return `${key} is not among the scored notes`;

    const rank = [...this.#scores.values()].filter((other) => other > score).length + 1;
    const place = `${key} is number ${rank} by meaning, score ${score.toFixed(SCORE_DECIMALS)}`;
    return score < minScore ? `${place}, under the limit of ${minScore}` : `${place}, but was not shown`;
  }
}

function recordingStore(hits: RecordedHits): RagVectorStorePort {
  const store = inProcessRagVectorStore();
  return {
    ...store,
    async search(...request) {
      const found = await store.search(...request);
      hits.record(found);
      return found;
    },
  };
}

function memoryStorage(): FileStorageLike {
  const values = new Map<string, string>();
  return {
    getItem: (key) => Promise.resolve(values.get(key)),
    setItem: (key, value) => Promise.resolve(void values.set(key, value)),
    removeItem: (key) => Promise.resolve(void values.delete(key)),
    hasItem: (key) => Promise.resolve(values.has(key)),
    allKeys: () => Promise.resolve([...values.keys()]),
  };
}

/** One process, so nothing else can hold the lock. */
const NO_LOCKS = {
  locks: { request: <Result>(_name: string, _options: unknown, task: () => Promise<Result>) => task() },
};

/** Nothing changes the graph during a run, and each language's index reads the English notes again. */
function cachedDatabase(database: SdkDatabase): SdkDatabase {
  const answers = new Map<string, Promise<unknown>>();
  return {
    datascriptQuery: <Result>(query: string, ...inputs: unknown[]) => {
      const key = JSON.stringify([query, inputs]);
      const answer = answers.get(key) ?? database.datascriptQuery(query, ...inputs);
      answers.set(key, answer);
      return answer as Promise<Result>;
    },
  };
}

const uuidsIn = (notes: readonly NestedNote[]): string[] =>
  notes.flatMap(({ uuid, children }) => [uuid, ...uuidsIn(children)]);

/** Only the example notes are indexed, so other pages in the graph never change a result. */
async function pageIdsOf(graph: SdkGraphPort, pages: readonly SearchPage[]): Promise<number[]> {
  const expected = pages.flatMap(({ blocks }) => uuidsIn(blocks));
  const nodes = await graph.byUuids(expected);
  if (nodes.length !== expected.length) throw new Error(EVAL_ERROR.notSeeded);

  return [...new Set(nodes.flatMap(({ pageId }) => pageId ?? []))];
}

export async function buildSearch(
  { graphName, graph, vectors, model, ensureGraph, pieceSize = DEFAULT_NOTE_PIECE_SIZE }: SearchParts,
  pages: readonly SearchPage[],
): Promise<EvalSearch> {
  const pageIds = await pageIdsOf(graph, pages);
  const hits = new RecordedHits();
  const rag = new NativeRag({
    profile: SEARCH_MODELS[model].profile,
    graphName,
    graph,
    pieceSize: () => pieceSize,
    content: { pageIds: () => Promise.resolve(pageIds), select: (_blocks, chunks) => [...chunks] },
    policy: new Policy(NO_RULES),
    policyUpdatedAt: 0,
    bannedWords: () => Promise.resolve([]),
    storage: memoryStorage(),
    locks: NO_LOCKS,
    vectors: recordingStore(hits),
    embed: (texts) => vectors.embed(texts),
    embedJobSize: TEXTS_PER_JOB,
    ensureGraph,
  });
  await rag.rebuild();
  return { rag, hits };
}

type SearchPlace = { graphName: string; database: SdkDatabase; model: SearchModelName };

/** For a graph that is not the one open in Logseq. Logseq still makes the vectors, on its GPU. */
export async function searchPartsFor(
  app: LogseqApp,
  { graphName, database, model }: SearchPlace,
): Promise<SearchParts> {
  return {
    ...{ graphName, model, vectors: await NoteVectors.open(app, SEARCH_MODELS[model].id) },
    graph: new SdkGraphPort({ db: cachedDatabase(database), graph: graphName }),
    ensureGraph: () => Promise.resolve(),
  };
}

/** What every search over the open graph shares. Close its `vectors` at the end. */
export async function openSearchParts(app: LogseqApp, model: SearchModelName): Promise<SearchParts> {
  const ensureGraph = async (): Promise<void> => void (await app.evalGraph());
  return {
    ...(await searchPartsFor(app, { graphName: await app.evalGraph(), database: app.database, model })),
    ensureGraph,
  };
}
