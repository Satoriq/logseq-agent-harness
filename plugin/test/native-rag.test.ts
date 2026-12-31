import assert from 'node:assert/strict';
import { test } from 'node:test';
import { CHAT_PAGE } from '../../core/src/contracts/chat-memory.ts';
import { Policy } from '../../core/src/policy/privacy-policy.ts';
import { parseRules } from '../../core/src/policy/privacy-rules.ts';
import { AGENT_INSTRUCTION_PROPERTY } from '../../core/src/contracts/projects.ts';
import type { GNode, PropertyInfo } from '../../core/src/graph/graph-entities.ts';
import { NATIVE_RAG_LEGACY_INDEX_KEY, NativeRag } from '../src/engine/native-rag.ts';
import type { NativeRagOptions } from '../src/engine/native-rag.ts';
import type { FileStorageLike } from '../src/engine/storage/index.ts';
import type { SdkGraphPort } from '../src/engine/sdk-graph/index.ts';
import { handleRagStoreRequest } from '../src/engine/native-rag/vector-store-protocol.ts';
import { RagVectorStore } from '../src/engine/native-rag/vector-store.ts';
import { RagStoreConnection } from '../src/engine/native-rag/rag-store-client.ts';
import { dotFloat16, toFloat16 } from '../src/engine/native-rag/vector-codec.ts';
import { QWEN_NOTES_PROFILE } from '../src/engine/native-rag/embedding-profiles.ts';
import { lexical } from '../src/engine/lexical/service.ts';
import { exactMatches } from '../src/engine/native-rag/hit-ranking.ts';
import { RagChunker } from '../../core/src/rag/rag-chunker.ts';

const uuid = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;

function node(overrides: Partial<GNode>): GNode {
  return {
    id: 0,
    uuid: null,
    title: '',
    name: null,
    ident: null,
    pageId: null,
    parentId: null,
    order: '0',
    journalDay: null,
    status: null,
    tags: [],
    refs: [],
    props: new Map(),
    properties: [],
    createdAt: null,
    updatedAt: null,
    createdFromProperty: null,
    parent: null,
    ...overrides,
  };
}

/** A tiny in-memory DB graph: pages hold blocks; each block's parent chain ends at its page. */
class FakeGraph {
  pages = new Map<number, GNode>();
  blocks = new Map<number, GNode>();
  pageReads: number[] = [];
  changedPages: number[] | null = null;

  addPage(id: number, title: string): GNode {
    const page = node({ id, uuid: uuid(id), title, name: title.toLowerCase() });
    this.pages.set(id, page);
    return page;
  }

  addBlock(id: number, pageId: number, title: string, overrides: Partial<GNode> = {}): GNode {
    const page = this.pages.get(pageId)!;
    const block = node({
      id,
      uuid: uuid(id),
      title,
      pageId,
      parentId: pageId,
      parent: page,
      order: String(id),
      ...overrides,
    });
    this.blocks.set(id, block);
    return block;
  }

  port(): SdkGraphPort {
    return {
      pageByTitle: async (title: string) => [...this.pages.values()].find((page) => page.title === title) ?? null,
      indexPageIdsComplete: async () => [...this.pages.keys()],
      pageBlocksWithChainsComplete: async (pageId: number) => {
        this.pageReads.push(pageId);
        return [...this.blocks.values()].filter((block) => block.pageId === pageId);
      },
      byIds: async (ids: readonly number[]) => ids.flatMap((id) => this.blocks.get(id) ?? this.pages.get(id) ?? []),
      byUuids: async (uuids: readonly string[]) =>
        uuids.flatMap((wanted) =>
          [...this.blocks.values(), ...this.pages.values()].filter((item) => item.uuid === wanted.toLowerCase()),
        ),
      blocksWithWords: async (words: readonly string[]) =>
        new Map(
          words.map((word) => [
            word,
            [...this.blocks.values()].filter(({ title }) => title.toLowerCase().includes(word)).map(({ id }) => id),
          ]),
        ),
      indexChangedPageIds: async () => this.changedPages ?? [...this.pages.keys()],
      childIds: async (parentIds: readonly number[]) =>
        [...this.blocks.values()].filter(({ parentId }) => parentIds.includes(parentId ?? -1)).map(({ id }) => id),
    } as unknown as SdkGraphPort;
  }
}

function storage(): FileStorageLike & { values: Map<string, string> } {
  const values = new Map<string, string>();
  return {
    values,
    getItem: async (key) => values.get(key),
    setItem: async (key, value) => {
      values.set(key, value);
    },
    removeItem: async (key) => {
      values.delete(key);
    },
    hasItem: async (key) => values.has(key),
    allKeys: async () => [...values.keys()],
  };
}

const locks = {
  locks: {
    request: async <T>(_name: string, _options: { mode: 'exclusive' }, operation: () => Promise<T>) => operation(),
  },
};

/** A deterministic "embedding": topic words light up fixed dimensions. */
const TOPICS = ['launch', 'budget', 'garden', 'recipe'];
function embedText(text: string): number[] {
  const lower = text.toLowerCase();
  const vector = TOPICS.map((topic) => (lower.includes(topic) ? 1 : 0.01));
  const norm = Math.hypot(...vector);
  return vector.map((value) => value / norm);
}

function rag(graph: FakeGraph, store: FileStorageLike, overrides: Partial<NativeRagOptions> = {}) {
  const embedded: string[] = [];
  const instance = new NativeRag({
    graphName: 'DB graph',
    graph: graph.port(),
    policy: new Policy({ deny: [], allow: [] }),
    storage: store,
    embed: async (texts) => {
      embedded.push(...texts);
      return texts.map(embedText);
    },
    ensureGraph: async () => undefined,
    policyUpdatedAt: 1,
    bannedWords: async () => [],
    locks,
    ...overrides,
  });
  return { instance, embedded };
}

function sampleGraph(): FakeGraph {
  const graph = new FakeGraph();
  graph.addPage(1, 'Project');
  graph.addPage(2, 'Home');
  graph.addBlock(11, 1, 'The launch moves to Friday after the review.');
  graph.addBlock(12, 1, 'Budget numbers are final for Q3.');
  graph.addBlock(21, 2, 'Garden: plant tomatoes in May.');
  return graph;
}

test('a build stores vectors only (no note text), deletes the v1 text index, and search re-reads live text', async () => {
  const graph = sampleGraph();
  const store = storage();
  const { instance } = rag(graph, store);
  await instance.rebuild();
  const stored = [...store.values.entries()].filter(([key]) => key.includes('/rag/'));
  assert.ok(stored.some(([key]) => key.endsWith('rag/v3/manifest.json')));
  assert.ok(stored.some(([key]) => /rag\/v3\/shard-\d{4}\.json$/u.test(key)));
  for (const [, value] of stored) {
    assert.ok(
      !value.includes('Friday') && !value.includes('tomatoes') && !value.includes('Budget numbers'),
      'no note text is stored',
    );
  }
  const results = await instance.search('When is the launch?');
  assert.equal(results[0]?.uuid, uuid(11));
  assert.match(results[0]?.text ?? '', /launch moves to Friday/);
  assert.match(results[0]?.label ?? '', /Project/);
  assert.equal(await instance.hasIndex(), true);
});

test('a build removes the v1 plaintext index', async () => {
  const graph = sampleGraph();
  const store = storage();
  const { instance } = rag(graph, store);
  await instance.rebuild();
  const scope = [...store.values.keys()]
    .find((key) => key.endsWith('rag/v3/manifest.json'))!
    .replace('rag/v3/manifest.json', '');
  store.values.set(scope + NATIVE_RAG_LEGACY_INDEX_KEY, '{"entries":[{"text":"old plaintext"}]}');
  graph.changedPages = [];
  const { instance: second } = rag(graph, store);
  await second.rebuild();
  assert.equal(store.values.has(scope + NATIVE_RAG_LEGACY_INDEX_KEY), false);
});

test('a v2 index counts as absent, and the next build deletes its files', async () => {
  const graph = sampleGraph();
  const store = storage();
  await rag(graph, store).instance.rebuild();
  for (const [key, value] of [...store.values.entries()]) {
    if (!key.includes('rag/v3/')) continue;
    store.values.delete(key);
    store.values.set(key.replace('rag/v3/', 'rag/v2/'), value.replace('"version":3', '"version":2'));
  }
  const { instance } = rag(graph, store);
  assert.equal(await instance.hasIndex(), false);
  assert.deepEqual(await instance.search('When is the launch?'), []);
  await instance.rebuild();
  assert.equal(
    [...store.values.keys()].some((key) => key.includes('rag/v2/')),
    false,
  );
  assert.equal((await instance.search('When is the launch?'))[0]?.uuid, uuid(11));
});

test('a normal chat search does not start a first-time whole-graph build', async () => {
  const graph = sampleGraph();
  let embedded = 0;
  const { instance } = rag(graph, storage(), {
    embed: async () => {
      embedded += 1;
      return [[1, 0, 0, 0]];
    },
  });
  assert.deepEqual(await instance.search('test'), []);
  assert.equal(embedded, 0);
  assert.deepEqual(graph.pageReads, []);
  assert.equal(await instance.hasIndex(), false);
});

test('banned words and hidden notes are never embedded', async () => {
  const graph = sampleGraph();
  graph.addPage(3, 'Secret');
  graph.addBlock(31, 3, 'Secret launch codes.');
  graph.addBlock(13, 1, 'Salary bands for the launch team.');
  const { instance, embedded } = rag(graph, storage(), {
    policy: new Policy({ deny: parseRules(['page:Secret']), allow: [] }),
    bannedWords: async () => ['salary'],
  });
  await instance.rebuild();
  assert.ok(embedded.length > 0);
  assert.ok(embedded.every((text) => !text.includes('Secret launch') && !text.includes('Salary')));
});

test('an interrupted build resumes without embedding finished pages again', async () => {
  const graph = new FakeGraph();
  for (let page = 1; page <= 4; page += 1) {
    graph.addPage(page, `Page ${page}`);
    for (let block = 0; block < 150; block += 1) {
      graph.addBlock(page * 1000 + block, page, `Launch note ${page}.${block} with enough words to matter.`);
    }
  }
  const store = storage();
  let calls = 0;
  const { instance } = rag(graph, store, {
    embedJobSize: 32,
    embed: async (texts) => {
      calls += 1;
      if (calls === 12) throw new Error('WebGPU device lost');
      return texts.map(embedText);
    },
  });
  await assert.rejects(() => instance.rebuild(), /device lost/);
  const { instance: resumed, embedded } = rag(graph, store, { embedJobSize: 32 });
  await resumed.rebuild();
  assert.ok(embedded.length > 0);
  assert.ok(embedded.length < 600, `resume embedded ${embedded.length} of 600 chunks`);
  assert.ok((await resumed.search('launch')).length > 0);
});

test('a refresh re-embeds only the edited fragment of the edited page', async () => {
  const graph = sampleGraph();
  const store = storage();
  const { instance, embedded } = rag(graph, store);
  await instance.rebuild();
  embedded.length = 0;
  graph.pageReads.length = 0;
  graph.blocks.get(12)!.title = 'Budget numbers moved to Q4.';
  await instance.refresh([uuid(12)]);
  assert.deepEqual(graph.pageReads, [1], 'only the edited page is read');
  assert.equal(embedded.length, 1);
  assert.match(embedded[0]!, /Q4/);
});

test('retrieval re-checks privacy live: deleted and newly hidden blocks never come back', async () => {
  const graph = sampleGraph();
  const policy = new Policy({ deny: parseRules(['tag:secret']), allow: [] });
  const { instance } = rag(graph, storage(), { policy });
  await instance.rebuild();
  assert.equal((await instance.search('launch'))[0]?.uuid, uuid(11));
  graph.blocks.get(11)!.tags = [{ id: 99, title: 'secret', ident: null }];
  assert.ok(
    (await instance.search('launch')).every((result) => result.uuid !== uuid(11)),
    'a block hidden after indexing is not returned',
  );
  graph.blocks.delete(12);
  assert.ok(
    (await instance.search('budget')).every((result) => result.uuid !== uuid(12)),
    'a deleted block is not returned',
  );
});

test('a privacy-snapshot change re-chunks pages but reuses unchanged vectors', async () => {
  const graph = sampleGraph();
  const store = storage();
  const { instance } = rag(graph, store);
  await instance.rebuild();
  const { instance: updated, embedded } = rag(graph, store, { policyUpdatedAt: 2 });
  await updated.rebuild();
  assert.deepEqual(graph.pageReads.slice(-2).sort(), [1, 2]);
  assert.equal(embedded.length, 0, 'unchanged fragments keep their vectors');
});

test('an exact text match lifts its vector hit', async () => {
  const graph = sampleGraph();
  graph.addBlock(22, 2, 'Zucchini notes for later.');
  const { instance } = rag(graph, storage());
  await instance.rebuild();
  const results = await instance.search('zucchini');
  assert.equal(results[0]?.uuid, uuid(22), 'the only block containing the word ranks first');
});

test('embedding jobs span pages and respect the job size', async () => {
  const updates: number[][] = [];
  const graph = new FakeGraph();
  for (let page = 1; page <= 5; page += 1) {
    graph.addPage(page, `Page ${page}`);
    graph.addBlock(page * 10, page, `Recipe ${page}.`);
  }
  const jobs: number[] = [];
  const { instance } = rag(graph, storage(), {
    embedJobSize: 3,
    onProgress: (progress) => {
      if (progress.phase === 'indexing') updates.push([progress.scanned, progress.pages, progress.embedded]);
    },
    embed: async (texts, report) => {
      report?.(1);
      jobs.push(texts.length);
      return texts.map(embedText);
    },
  });
  await instance.rebuild();
  assert.deepEqual(jobs, [3, 2]);
  assert.ok(updates.some(([scanned, pages, embedded]) => scanned === 3 && pages === 0 && embedded === 1));
  assert.ok(updates.some(([, , embedded]) => embedded === 4));
  assert.deepEqual(updates.at(-1), [5, 5, 5]);
});

test('Orchestrator chats get block references only, already filtered for the provider locality', async () => {
  const graph = sampleGraph();
  graph.addBlock(14, 1, 'Private launch worries.', { tags: [{ id: 98, title: 'private', ident: null }] });
  const { instance } = rag(graph, storage());
  await instance.rebuild();
  const local = await instance.searchRefs('launch', { locality: 'local', purpose: 'automatic' });
  const cloud = await instance.searchRefs('launch', { locality: 'cloud', purpose: 'automatic' });
  assert.ok(
    local.some((ref) => ref.uuid === uuid(14)),
    'a local model may see the #private note',
  );
  assert.ok(
    cloud.every((ref) => ref.uuid !== uuid(14)),
    'a cloud model never gets the #private note',
  );
  assert.ok(
    cloud.every((ref) => Object.keys(ref).sort().join() === 'ordinal,uuid'),
    'only references, never text',
  );
});

test('a chat of a project finds only its notes, whatever ranks higher elsewhere', async () => {
  const graph = sampleGraph();
  const list = graph.addPage(80, 'AI Projects');
  const project = graph.addPage(81, 'Rocket');
  graph.addBlock(82, list.id, `[[${project.uuid}]]`, {
    refs: [{ id: 81, uuid: project.uuid, title: 'Rocket', isPage: true }],
  });
  graph.addBlock(83, project.id, 'The launch budget and the garden recipe.');
  const port = graph.port();
  Object.assign(port, {
    childIds: async () => [],
    backlinks: async () => [graph.blocks.get(11)],
  });
  const { instance } = rag(graph, storage(), { graph: port });
  await instance.rebuild();
  const found = async (project?: string, question = 'launch') =>
    (await instance.search(question, { project })).map((result) => result.uuid);
  assert.ok((await found(undefined, 'budget')).includes(uuid(12)));
  assert.deepEqual((await found(uuid(81))).sort(), [uuid(11), uuid(83)], 'its page, and a line that links to it');
  assert.deepEqual(await found(uuid(81), 'budget'), [uuid(83)]);
  assert.deepEqual(await found(uuid(99)), [], 'an unknown project finds nothing, not everything');
  const chosen = `[Note search: all, created any to any, project ${uuid(81)}]\nbudget`;
  assert.deepEqual(await found(undefined, chosen), [uuid(83)], 'a project that the user picked for this message');
});

test('a question gets only related notes: no unrelated ones, and a shared word alone is not enough', async () => {
  const graph = sampleGraph();
  graph.addBlock(13, 1, 'Budget for the zucchini order.');
  const { instance } = rag(graph, storage());
  await instance.rebuild();
  const results = await instance.search('launch zucchini');
  assert.deepEqual(
    results.map((result) => result.uuid),
    [uuid(11)],
    'the budget note shares the word "zucchini" but not the meaning',
  );
  assert.deepEqual(await instance.search('launch zucchini', { purpose: 'requested' }), results);
});

test('a score limit counts from the next search on, for its own kind of search, without a new index', async () => {
  // The question scores 0.6 with the note about the launch and 0.4 with every other note.
  const vector = (score: number): number[] => [score, Math.sqrt(1 - score ** 2)];
  const embed = async (texts: readonly string[]): Promise<number[][]> =>
    texts.map((text) => (text.startsWith('Instruct:') ? [1, 0] : vector(text.includes('launch moves') ? 0.6 : 0.4)));
  let minScores = { automatic: 0.5, requested: 0.3 };
  const { instance } = rag(sampleGraph(), storage(), { embed, minScores: () => minScores });
  await instance.rebuild();
  const count = async (purpose: 'automatic' | 'requested') => (await instance.search('when', { purpose })).length;
  assert.deepEqual([await count('automatic'), await count('requested')], [1, 3]);
  minScores = { automatic: 0.3, requested: 0.7 };
  assert.deepEqual([await count('automatic'), await count('requested')], [3, 0]);
});

/** A fake vector worker: the real request handler, answering asynchronously like postMessage. */
class FakeRagWorker {
  readonly stores = new Map<string, RagVectorStore>();
  readonly transfers: number[] = [];
  #message: ((event: { data: unknown }) => void) | null = null;
  #error: ((event: { message?: string }) => void) | null = null;
  terminated = false;
  addEventListener(type: 'message' | 'error', listener: (event: never) => void): void {
    if (type === 'message') this.#message = listener as (event: { data: unknown }) => void;
    else this.#error = listener as (event: { message?: string }) => void;
  }
  postMessage(message: unknown, transfer: Transferable[] = []): void {
    this.transfers.push(transfer.length);
    // Structured clone, as postMessage does: the handler sees a copy.
    const copy = structuredClone(message);
    setTimeout(() => {
      const reply = handleRagStoreRequest(this.stores, copy);
      if (reply) this.#message?.({ data: reply });
    }, 0);
  }
  crash(): void {
    this.#error?.({ message: 'out of memory' });
  }
  terminate(): void {
    this.terminated = true;
  }
}

test("the vector store round-trips shards, reuses vectors by hash and returns each block's best fragment", () => {
  const store = new RagVectorStore();
  const a = uuid(1);
  const b = uuid(2);
  store.setPage(5, 0, [
    { uuid: a, ordinal: 0, hash: 'h1', vector: toFloat16([1, 0]) },
    { uuid: a, ordinal: 1, hash: 'h2', vector: toFloat16([0.6, 0.8]) },
    { uuid: b, ordinal: 0, hash: 'h3', vector: toFloat16([0, 1]) },
  ]);
  const raw = store.serialize(0, 2)!;
  assert.equal(store.serialize(9, 2), null, 'an unused shard serializes to nothing');
  const loaded = new RagVectorStore();
  assert.deepEqual(loaded.loadShard({ shard: 0, raw, dims: 2, pageIds: [5] }), [
    { pageId: 5, uuids: [a, a, b], hashes: ['h1', 'h2', 'h3'] },
  ]);
  assert.deepEqual(
    loaded.loadShard({ shard: 0, raw, dims: 2, pageIds: [6] }),
    [],
    'pages the manifest puts elsewhere are skipped',
  );
  assert.deepEqual(
    loaded.search(Float32Array.from([0, 1]), 5).map((hit) => [hit.uuid, hit.ordinal]),
    [
      [b, 0],
      [a, 1],
    ],
  );
  loaded.setPage(5, 0, [{ uuid: a, ordinal: 0, hash: 'h2', vector: null }]);
  assert.equal(loaded.size(), 1);
  assert.throws(
    () => loaded.setPage(5, 0, [{ uuid: a, ordinal: 0, hash: 'unknown', vector: null }]),
    /no earlier vector/,
  );
});

test('the vector worker protocol refuses malformed requests and frees a graph on dispose', () => {
  const stores = new Map<string, RagVectorStore>();
  assert.equal(handleRagStoreRequest(stores, { op: 'clear' }), null, 'no id, no reply');
  assert.deepEqual(handleRagStoreRequest(stores, { id: 1, store: 'g', op: 'search', query: [1, 2], limit: 3 }), {
    id: 1,
    ok: false,
    error: 'Invalid native RAG search.',
  });
  assert.equal(handleRagStoreRequest(stores, { id: 2, store: 'g', op: 'drop-everything' })?.ok, false);
  assert.equal(handleRagStoreRequest(stores, { id: 3, store: '', op: 'clear' })?.ok, false);
  assert.equal(
    handleRagStoreRequest(stores, {
      id: 4,
      store: 'g',
      op: 'set-page',
      pageId: 1,
      shard: 0,
      items: [{ uuid: uuid(1), ordinal: 0, hash: 'h', vector: [1, 2] }],
    })?.ok,
    false,
    'vectors must be float16 arrays',
  );
  assert.deepEqual(handleRagStoreRequest(stores, { id: 5, store: 'g', op: 'clear' }), { id: 5, ok: true, value: null });
  assert.equal(stores.has('g'), true);
  handleRagStoreRequest(stores, { id: 6, store: 'g', op: 'dispose' });
  assert.equal(stores.has('g'), false);
});

test('through the vector worker, build and search give the same answers and new vectors are handed over', async () => {
  const graph = sampleGraph();
  const store = storage();
  const worker = new FakeRagWorker();
  const connection = new RagStoreConnection(() => worker);
  const { instance } = rag(graph, store, { vectors: connection.store('DB graph') });
  await instance.rebuild();
  assert.ok(
    worker.transfers.some((count) => count > 0),
    'new vectors are transferred, not copied',
  );
  assert.equal(worker.stores.get('DB graph')?.size(), 3);
  const results = await instance.search('When is the launch?');
  assert.equal(results[0]?.uuid, uuid(11));

  const inProcess = rag(sampleGraph(), storage());
  await inProcess.instance.rebuild();
  assert.deepEqual(
    (await inProcess.instance.search('When is the launch?')).map((result) => result.uuid),
    results.map((result) => result.uuid),
  );
});

test('concurrent first searches load each vector shard once and later searches reuse it', async () => {
  const graph = sampleGraph();
  const store = storage();
  await rag(graph, store).instance.rebuild();
  const reads: string[] = [];
  const { instance } = rag(graph, {
    ...store,
    getItem: async (key) => {
      reads.push(key);
      return store.getItem(key);
    },
  });

  const [garden, budget] = await Promise.all([instance.search('garden'), instance.search('budget')]);
  assert.equal(garden[0]?.uuid, uuid(21));
  assert.equal(budget[0]?.uuid, uuid(12));
  assert.equal((await instance.search('launch'))[0]?.uuid, uuid(11));
  const shards = [...store.values.keys()].filter((key) => key.includes('/rag/v3/shard-'));
  assert.ok(shards.length > 0);
  assert.deepEqual(reads.filter((key) => shards.includes(key)).sort(), shards.sort());
  assert.equal(reads.filter((key) => key.endsWith('/rag/v3/manifest.json')).length, 1);
});

test('a vector worker that dies is restarted and the index loads its shards again', async () => {
  const graph = sampleGraph();
  const store = storage();
  const workers: FakeRagWorker[] = [];
  const connection = new RagStoreConnection(() => {
    const worker = new FakeRagWorker();
    workers.push(worker);
    return worker;
  });
  const { instance } = rag(graph, store, { vectors: connection.store('DB graph') });
  await instance.rebuild();
  assert.equal((await instance.search('garden tomatoes'))[0]?.uuid, uuid(21));
  const pending = connection.call('DB graph', { op: 'serialize', shard: 0, dims: 4 });
  workers[0]!.crash();
  await assert.rejects(pending, /out of memory/);
  assert.equal(workers[0]!.terminated, true);
  assert.equal(connection.generation, 1);
  // The next search starts a fresh worker, reloads the saved shards and still finds the note.
  assert.equal((await instance.search('garden tomatoes'))[0]?.uuid, uuid(21));
  assert.equal(workers.length, 2);
  assert.equal(workers[1]!.stores.get('DB graph')?.size(), 3);
});

test('a matching question wins despite orthogonal embeddings, with live privacy checks', async () => {
  const graph = sampleGraph();
  graph.addPage(3, CHAT_PAGE);
  graph.addBlock(30, 3, 'What is NodeJS?');
  graph.addBlock(31, 1, 'What is NodeJS?');
  graph.addBlock(32, 1, 'What is NodeJS used for?');
  let banned: string[] = [];
  const { instance } = rag(graph, storage(), {
    embed: async (texts) =>
      texts.map((text) => (text.startsWith('Instruct:') || !text.includes('NodeJS') ? [1, 0] : [0, 1])),
    bannedWords: async () => banned,
  });
  await instance.rebuild();
  for (const purpose of ['automatic', 'requested'] as const) {
    for (const query of ['What is NodeJS?', 'what is Node.js, description']) {
      const results = await instance.search(query, { purpose });
      assert.equal(results[0]?.uuid, uuid(31));
      assert.ok(!results.some((hit) => hit.uuid === uuid(32)));
    }
  }
  banned = ['NodeJS'];
  assert.ok(!(await instance.search('What is NodeJS?')).some((hit) => hit.uuid === uuid(31)));
});

test('scope, alternative readings and the diversity switch only select live visible sources', async () => {
  const graph = sampleGraph();
  graph.addBlock(13, 1, 'The launch moves to Friday after the review.');
  const journal = graph.addPage(3, 'Feb 7');
  journal.journalDay = 20260207;
  graph.addBlock(31, 3, 'Launch evidence from the diary.', { status: 'Todo' });
  graph.addBlock(32, 3, 'Private launch test.', { tags: [{ id: 98, title: 'private', ident: null }] });
  let diverse = false;
  const { instance, embedded } = rag(graph, storage(), { sourceDiversity: () => diverse });
  await instance.rebuild();
  const top = async () => (await instance.search('launch', { limit: 2, locality: 'cloud' })).map((row) => row.uuid);
  assert.deepEqual(await top(), [uuid(11), uuid(13)]);
  diverse = true;
  assert.deepEqual(await top(), [uuid(11), uuid(31)]);
  const results = await instance.search('[Note search: journals, journal 2026-02-07 to 2026-02-07]\nlaunch or garden', {
    locality: 'cloud',
  });
  assert.deepEqual(
    results.map((item) => item.uuid),
    [uuid(31)],
  );
  assert.deepEqual(
    embedded.slice(-3),
    ['launch or garden', 'launch', 'garden'].map((reading) => QWEN_NOTES_PROFILE.query(reading, 2)),
  );
  assert.deepEqual(await instance.search('[Note search: tasks, journal 2026-02-08 to any]\nlaunch'), []);
});

test('hidden leading matches do not crowd a visible hit out of the live pool', async () => {
  const graph = new FakeGraph();
  graph.addPage(1, 'Mystery');
  for (let i = 2; i < 20; i += 1) {
    graph.addBlock(i, 1, `Private launch ${i}`, { tags: [{ id: 90, title: 'private', ident: null }] });
  }
  graph.addBlock(20, 1, 'Public launch notes');
  const { instance } = rag(graph, storage());
  await instance.rebuild();
  assert.deepEqual(
    (await instance.search('launch', { locality: 'cloud' })).map((hit) => hit.uuid),
    [uuid(20)],
  );
});

test('a stale vector cannot return a block moved to the excluded chat page', async () => {
  const graph = sampleGraph();
  const { instance } = rag(graph, storage());
  await instance.rebuild();
  graph.addPage(3, CHAT_PAGE);
  graph.addBlock(11, 3, 'Launch ChatCanary415');
  const response = await instance.context('launch');
  assert.doesNotMatch(JSON.stringify(response), /ChatCanary415/);
});

test('if the privacy policy changes during retrieval, already rendered passages are discarded', async () => {
  const graph = sampleGraph();
  const port = graph.port();
  const read = port.byIds;
  const policy = new Policy({ allow: [], deny: [] });
  const { instance } = rag(graph, storage(), { graph: port, policy });
  await instance.rebuild();
  graph.addBlock(11, 1, 'Launch CanaryPolicy844', { refs: [{ id: 2, title: 'Home', uuid: uuid(2), isPage: true }] });
  port.byIds = async (ids) => {
    const nodes = await read(ids);
    if (ids.includes(2))
      policy.setLevels({ local: [], cloud: [], none: [{ kind: 'page', source: 'Project', title: 'project' }] });
    return nodes;
  };
  assert.deepEqual(await instance.search('launch'), []);
});

test('unpicked skills stay out of embeddings, retrieved notes and citations', async () => {
  const graph = sampleGraph();
  graph.addPage(3, 'AI skills');
  graph.addBlock(31, 3, 'Launch SkillCanary337');
  const { instance, embedded } = rag(graph, storage());
  await instance.rebuild();
  assert.doesNotMatch(JSON.stringify(embedded), /SkillCanary337/);
  for (const locality of ['cloud', 'local'] as const) {
    const results = await instance.search('launch', { locality });
    assert.ok(results.length);
    assert.doesNotMatch(JSON.stringify(results), /SkillCanary337/);
  }
});

test('a hidden link cannot promote an unrelated result as an exact heading', async () => {
  const graph = sampleGraph();
  const secret = graph.addPage(3, 'HiddenKey823');
  secret.tags = [{ id: 98, title: 'private', ident: null }];
  graph.addBlock(33, 1, '[[HiddenKey823]]', { refs: [{ id: 3, title: secret.title, uuid: uuid(3), isPage: true }] });
  const { instance } = rag(graph, storage(), {
    embed: async (texts) => texts.map((t) => (t.startsWith('Instruct:') ? [1, 0] : [0, 1])),
  });
  await instance.rebuild();
  assert.deepEqual(await instance.search('[[HiddenKey823]]', { locality: 'cloud' }), []);
  assert.deepEqual(
    (await instance.search('[[HiddenKey823]]', { locality: 'local' })).map((hit) => hit.uuid),
    [uuid(33)],
  );
});

test('long source labels are checked for banned words even past the clipped metadata prefix', async () => {
  const graph = new FakeGraph();
  let parent = graph.addPage(1, 'P'.repeat(94));
  for (let id = 2; id <= 4; id += 1) parent = graph.addBlock(id, 1, 'A'.repeat(94), { parent, parentId: parent.id });
  graph.addBlock(5, 1, 'LabelCanary177 ' + 'More text. '.repeat(130) + 'launch', { parent, parentId: parent.id });
  let banned: string[] = [];
  const { instance } = rag(graph, storage(), { bannedWords: async () => banned });
  await instance.rebuild();
  assert.match(JSON.stringify(await instance.context('launch')), /LabelCanary177/);
  banned = ['LabelCanary177'];
  assert.doesNotMatch(JSON.stringify(await instance.context('launch')), /LabelCanary177/);
});

test('an index with older vectors still answers, and one new build replaces every vector', async () => {
  const graph = sampleGraph();
  const store = storage();
  const older = { ...QWEN_NOTES_PROFILE, embedding: 1 };
  await rag(graph, store, { profile: older }).instance.rebuild();
  const key = [...store.values.keys()].find((name) => name.endsWith('manifest.json'))!;
  const manifest = JSON.parse(store.values.get(key)!) as Record<string, unknown>;
  delete manifest.embedding; // saved before this was tracked
  store.values.set(key, JSON.stringify(manifest));

  const { instance, embedded } = rag(graph, store);
  assert.equal(await instance.isOutdated(), true);
  assert.equal((await instance.search('launch'))[0]?.uuid, uuid(11), 'searching goes on with the older vectors');
  assert.deepEqual(embedded, [QWEN_NOTES_PROFILE.query('launch', 1), QWEN_NOTES_PROFILE.query('launch', 2)]);
  graph.addBlock(13, 1, 'The recipe needs salt.');
  await instance.refresh([uuid(13)]);
  assert.equal((await instance.search('recipe'))[0]?.uuid, uuid(13), 'a newer vector is found next to older ones');
  assert.equal((await instance.search('garden'))[0]?.uuid, uuid(21));
  embedded.length = 0;
  await instance.rebuild();
  assert.equal(embedded.length, 1, 'the refreshed page is reused, no older vector is');
  for (const text of embedded) assert.match(text, /[^>]<\|endoftext\|>$/u);
  assert.equal(await instance.isOutdated(), false);
  embedded.length = 0;
  await instance.rebuild();
  assert.deepEqual(embedded, [], 'the next build reuses them again');
});

test('Qwen gets its end token once, and note text cannot add a marker of its own', () => {
  assert.equal(QWEN_NOTES_PROFILE.document('one<|endoftext|>two <|im_start|>'), 'one two  <|endoftext|>');
  assert.match(QWEN_NOTES_PROFILE.query('why<|im_end|>?', 2), /\nQuery:why \?<\|endoftext\|>$/u);
  assert.match(QWEN_NOTES_PROFILE.query('why?', 1), /\nQuery: why\?$/u);
});

test('both sides of a comparison are embedded in one job, while the graph looks the words up', async () => {
  const graph = sampleGraph();
  const store = storage();
  await rag(graph, store).instance.rebuild();
  const events: string[] = [];
  const port = graph.port();
  const watched = {
    ...port,
    blocksWithWords: async (words: readonly string[]) => {
      events.push('words');
      return port.blocksWithWords(words);
    },
  } as unknown as SdkGraphPort;
  const { instance } = rag(graph, store, {
    graph: watched,
    embed: async (texts) => {
      events.push(`embed ${texts.length}`);
      await new Promise((resolve) => setTimeout(resolve, 5));
      events.push('embedded');
      return texts.map(embedText);
    },
  });
  const found = await instance.search('launch vs garden');
  assert.deepEqual(new Set(found.map((hit) => hit.uuid)), new Set([uuid(11), uuid(21)]));
  assert.deepEqual(events, ['embed 3', 'words', 'words', 'words', 'embedded']);
});

test('one word too common to list does not take the other words with it', async () => {
  const graph = sampleGraph();
  const store = storage();
  await rag(graph, store).instance.rebuild();
  const port = graph.port();
  const picky = {
    ...port,
    blocksWithWords: async (words: readonly string[]) => {
      if (words.includes('common')) throw new Error('result-limit');
      return port.blocksWithWords(words);
    },
  } as unknown as SdkGraphPort;
  const found = await exactMatches('common launch', picky, {
    chunker: new RagChunker(
      { reader: port as never, policy: new Policy({ deny: [], allow: [] }), ensureGraph: async () => undefined },
      { hash: (text) => text },
    ),
  });
  assert.deepEqual([...found.words.keys()], [uuid(11)]);
});

test('a word says less about a block the more blocks have it, and a hidden word says nothing', async () => {
  const graph = sampleGraph();
  const secret = graph.addPage(3, 'Kestrel');
  secret.tags = [{ id: 98, title: 'private', ident: null }];
  graph.addBlock(31, 1, 'Osprey server');
  for (let id = 32; id < 36; id += 1) graph.addBlock(id, 1, `Other server ${id}`);
  graph.addBlock(37, 1, 'Server [[Kestrel]]', {
    refs: [{ id: 3, title: secret.title, uuid: uuid(3), isPage: true }],
  });
  const chunker = new RagChunker(
    {
      reader: graph.port() as never,
      policy: new Policy({ deny: ['tag:private'], allow: [] }),
      ensureGraph: async () => undefined,
    },
    { hash: (text) => text },
  );
  const weight = async (query: string, id: number) =>
    (await exactMatches(query, graph.port(), { chunker })).words.get(uuid(id)) ?? 0;

  assert.ok((await weight('which server is osprey', 31)) > 2 * (await weight('which server is osprey', 32)));
  assert.equal(await weight('which server is kestrel', 37), await weight('which server is kestrel', 32));
});

test('the rules for the AI under a field are not part of the index, and the notes of that field are', async () => {
  const graph = sampleGraph();
  const property = (id: number, title: string): PropertyInfo => {
    graph.addPage(id, title);
    return {
      id,
      ident: `user.property/p${id}`,
      title,
      type: 'default',
      many: false,
      builtIn: false,
      choices: [],
    };
  };
  const text = (value: string) => ({ text: value, raw: value, target: null, refs: [] });
  const rule = property(70, AGENT_INSTRUCTION_PROPERTY);
  const field = graph.addBlock(40, 1, 'Meetings', {
    properties: [
      { info: rule, values: [text('Copy my tasks')] },
      { info: property(71, 'Room'), values: [text('Blue')] },
    ],
  });
  const value = graph.addBlock(41, 1, 'Copy my tasks', { parentId: 40, parent: field, createdFromProperty: rule.id });
  graph.addBlock(42, 1, 'Only those of today', { parentId: 41, parent: value });
  graph.addBlock(43, 1, 'We chose the green logo', { parentId: 40, parent: field });
  const chunker = new RagChunker(
    { reader: graph.port() as never, policy: new Policy({ deny: [], allow: [] }), ensureGraph: async () => undefined },
    { hash: (value) => value },
  );
  const indexed = (await chunker.chunks([...graph.blocks.values()])).map((chunk) => chunk.text).join('\n');

  assert.match(indexed, /Room: Blue/);
  assert.match(indexed, /We chose the green logo/);
  assert.doesNotMatch(indexed, /Copy my tasks|Only those of today|Agent instruction/);
});

test('a large index gives the same best matches as scoring every vector exactly', () => {
  const dims = 320;
  let seed = 5;
  const random = (): number => (seed = (seed * 16_807) % 2_147_483_647) / 2_147_483_647 - 0.5;
  const unit = (values: number[]): Float32Array => {
    const norm = Math.hypot(...values);
    return Float32Array.from(values, (value) => value / norm);
  };
  const query = unit(Array.from({ length: dims }, random));
  const store = new RagVectorStore();
  const exact: { id: string; score: number }[] = [];
  for (let page = 0; page < 1_000; page += 1) {
    const items = Array.from({ length: 10 }, (_, index) => {
      const id = uuid(page * 10 + index);
      const pull = (page * 10 + index) % 97 === 0 ? 0.2 : 0;
      const vector = toFloat16(unit(Array.from(query, (value) => value * pull * 10 + random())));
      exact.push({ id, score: dotFloat16(vector, query) });
      return { uuid: id, ordinal: 0, hash: id, vector };
    });
    store.setPage(page, 0, items);
  }
  exact.sort((first, second) => second.score - first.score);
  const hits = store.search(query, 24);
  assert.deepEqual(
    hits.map(({ uuid: id, score }) => ({ id, score })),
    exact.slice(0, 24),
  );
  const only = exact[9_900]!.id;
  assert.deepEqual(
    store.search(query, 5, { within: { pageIds: new Set(), uuids: new Set([only]) } }).map((hit) => hit.uuid),
    [only],
    'a project search looks at its own blocks only',
  );
  assert.deepEqual(store.search(Float32Array.from([1, 0]), 5), [], 'vectors of another size never match');
});

test('a search can keep to the vectors made in one way', () => {
  const store = new RagVectorStore();
  const vector = () => toFloat16([1, 0]);
  store.setPage(1, 0, [
    { uuid: uuid(1), ordinal: 0, hash: 'abc', vector: vector() },
    { uuid: uuid(2), ordinal: 0, hash: '2:abc', vector: vector() },
  ]);
  const found = (embedding?: number) =>
    store.search(Float32Array.from([1, 0]), 5, { embedding }).map((hit) => hit.uuid);
  assert.deepEqual(found(1), [uuid(1)]);
  assert.deepEqual(found(2), [uuid(2)]);
  assert.deepEqual(found(), [uuid(1), uuid(2)]);
});

/** Compares only a block's own line, so a child is not found through its parent's name in its path. */
const OWN_LINE = /Block: (.*)/u;
const embedOwnLine = async (texts: readonly string[]) =>
  texts.map((text) => embedText(/launch/iu.test(OWN_LINE.exec(text)?.[1] ?? text) ? 'launch' : 'recipe'));

/** "Launch question" matches "launch"; its three children don't. */
function graphWithAnswers(): FakeGraph {
  const graph = new FakeGraph();
  graph.addPage(1, 'Work');
  const parent = graph.addBlock(10, 1, 'Launch question', { status: 'Todo' });
  const child = { parentId: 10, parent };
  graph.addBlock(13, 1, 'Third: bring the ladder', child);
  graph.addBlock(11, 1, 'First: on Friday', child);
  graph.addBlock(12, 1, 'Second: the door code', { ...child, tags: [{ id: 99, uuid: null, title: 'private' }] });
  graph.blocks.get(11)!.order = '1';
  graph.blocks.get(13)!.order = '3';
  return graph;
}

test('a found block brings its direct children, in order and without the ones this model may not see', async () => {
  const { instance } = rag(graphWithAnswers(), storage(), { embed: embedOwnLine });
  await instance.rebuild();
  const [found] = await instance.search('launch', { locality: 'cloud' });
  assert.equal(found?.uuid, uuid(10));
  assert.match(found.text, /- First: on Friday\n- Third: bring the ladder$/u);
  assert.doesNotMatch(found.text, /door code/u);
  const [local] = await instance.search('launch', { locality: 'local' });
  assert.match(local?.text ?? '', /First: on Friday\n- Second: the door code.*\n- Third/u);
});

test('a found child is shown once in its parent, and a child outside the search scope is no result of its own', async () => {
  const graph = graphWithAnswers();
  graph.blocks.get(11)!.title = 'First: the launch is on Friday';
  const { instance } = rag(graph, storage(), { embed: embedOwnLine });
  await instance.rebuild();
  const everything = await instance.search('launch');
  assert.deepEqual(everything.map((note) => note.uuid).sort(), [uuid(10), uuid(11)]);
  const parent = everything.find((note) => note.uuid === uuid(10));
  assert.equal(parent?.text.match(/the launch is on Friday/gu)?.length, 1);

  const tasks = await instance.search('[Note search: tasks, created any to any]\nlaunch');
  assert.deepEqual(
    tasks.map((note) => note.uuid),
    [uuid(10)],
  );
  assert.match(tasks[0]?.text ?? '', /the launch is on Friday/u);
});

test('changing piece size reuses the full fragment and replaces extra pieces on rebuild', async () => {
  const { noteContent } = await import('../src/engine/native-rag/past-chats.ts');
  const { readPieceSize } = await import('../src/engine/native-rag/note-pieces.ts');
  assert.equal(readPieceSize(0), 200);
  assert.equal(readPieceSize('0'), 200);
  const graph = new FakeGraph();
  graph.addPage(1, 'Work');
  graph.addBlock(11, 1, 'Background information. '.repeat(30) + 'Launch on Tuesday.');
  graph.changedPages = [];
  const store = storage();
  const build = async (size: 140 | 200) => {
    const content = noteContent(graph.port(), () => ({ questions: false, answers: false }), size);
    const index = rag(graph, store, { content });
    await index.instance.rebuild();
    return index;
  };
  const legacy = rag(graph, store);
  await legacy.instance.rebuild();
  assert.equal(legacy.embedded.length, 1);
  const content = noteContent(graph.port(), () => ({ questions: false, answers: false }), 200);
  assert.equal(await rag(graph, store, { content }).instance.isOutdated(), true, 'asks for one build');
  const extra = await build(200);
  assert.equal(await extra.instance.isOutdated(), false);
  assert.ok(extra.embedded.length > 1);
  const sentence = 'Background information.'.length + 1;
  assert.ok(extra.embedded.every((text) => text.length <= QWEN_NOTES_PROFILE.document('').length + 200 + sentence));
  assert.ok(
    extra.embedded.every((text) => /[.]<\|endoftext\|>$/u.test(text)),
    'every piece ends with its sentence',
  );
  assert.match((await extra.instance.search('launch'))[0]?.text ?? '', /Background information.*Tuesday/);
  assert.equal((await build(200)).embedded.length, 0);
  assert.ok((await build(140)).embedded.length > 0);
  assert.ok((await build(200)).embedded.length > 0);
});

test('combined search caps visible lists independently and fusion votes only on visible ranks', async (t) => {
  const graph = sampleGraph();
  graph.addBlock(13, 1, 'Launch checklist');
  const port = Object.assign(graph.port(), { graph: 'DB graph' });
  const { instance } = rag(graph, storage(), { graph: port });
  await instance.rebuild();
  const scores = new Map([
    [99, 100],
    [12, 6],
    [13, 10],
    [21, 1],
  ]);
  t.mock.method(lexical, 'search', async () =>
    [...scores].map(([id, score]) => ({ uuid: uuid(id), heading: false, phrase: false, score })),
  );
  const combined = await instance.search('launch', { rrf: false, hybridWords: 2, hybridVectors: 2, locality: 'cloud' });
  assert.deepEqual(
    combined.map((hit) => hit.uuid),
    [uuid(12), uuid(13), uuid(11)],
  );
  const fused = await instance.search('launch', { rrf: true, limit: 1, locality: 'cloud' });
  assert.deepEqual(
    fused.map((hit) => hit.uuid),
    [uuid(13), uuid(11), uuid(12)],
  );
  assert.equal(fused[0]?.score, 2 / 12);
  const capped = await instance.search('launch', { hybridWords: 1, hybridVectors: 1, locality: 'cloud' });
  assert.deepEqual(capped.map((hit) => hit.uuid).sort(), [uuid(11), uuid(12)].sort());
  assert.deepEqual(
    capped.map((hit) => hit.score),
    [1 / 11, 1 / 11],
  );
  const filtered = await instance.search('launch', {
    hybridWords: 2,
    hybridVectors: 1,
    locality: 'cloud',
    bm25Cutoff: 0.7,
  });
  assert.deepEqual(filtered.map((hit) => hit.uuid).sort(), [uuid(11), uuid(13)].sort());
});

test('unlimited hybrid lists cross the old 200-hit boundary and support independent limits', async (t) => {
  const graph = new FakeGraph();
  graph.addPage(1, 'Notes');
  for (let id = 2; id < 212; id++) graph.addBlock(id, 1, 'Launch');
  graph.addBlock(212, 1, 'Garden');
  graph.addBlock(213, 1, 'Budget');
  const port = Object.assign(graph.port(), { graph: 'DB graph' });
  let cutoff = 0.7;
  const { instance } = rag(graph, storage(), { graph: port, bm25Cutoff: () => cutoff });
  await instance.rebuild();
  t.mock.method(lexical, 'search', async () =>
    [212, 213].map((id) => ({ uuid: uuid(id), heading: false, phrase: false, score: id === 212 ? 10 : 6 })),
  );
  assert.equal((await instance.search('launch')).length, 211);
  assert.equal((await instance.search('launch', { bm25Cutoff: 0 })).length, 212);
  assert.equal((await instance.search('launch', { gemmaCutoff: 0 })).length, 212);
  assert.equal((await instance.search('launch')).length, 211);
  assert.equal((await instance.search('launch', { allowLexical: false, hybridVectors: 0 })).length, 210);
  assert.equal((await instance.search('launch', { allowLexical: false, hybridVectors: 4 })).length, 4);
  cutoff = 0.5;
  assert.equal((await instance.search('launch')).length, 212);
  assert.equal((await instance.search('launch', { hybridWords: 1, hybridVectors: 0 })).length, 211);
  assert.equal((await instance.search('launch', { hybridVectors: 3, hybridWords: 0 })).length, 5);
});

test('private matches beyond the vector cutoff cannot displace a cloud result, including after reload', async (t) => {
  const graph = new FakeGraph();
  graph.addPage(1, 'Notes');
  for (let id = 2; id < 212; id++) {
    graph.addBlock(id, 1, 'Launch', { tags: [{ id: 999, title: 'private', ident: null }] });
  }
  graph.addBlock(212, 1, 'Launch budget');
  const store = storage();
  const port = Object.assign(graph.port(), { graph: 'DB graph' });
  const { instance } = rag(graph, store, { graph: port });
  await instance.rebuild();
  t.mock.method(lexical, 'search', async () => []);
  const loaded = rag(graph, store, { graph: port }).instance;
  for (const rrf of [false, true]) {
    const cloud = await loaded.search('launch', { locality: 'cloud', rrf });
    assert.deepEqual(
      cloud.map((hit) => hit.uuid),
      [uuid(212)],
    );
    assert.equal((await loaded.search('launch', { locality: 'local', rrf }))[0]?.uuid, uuid(2));
  }
});

test('a private child never supplies a semantic match for its public parent in cloud search', async (t) => {
  const graph = new FakeGraph();
  graph.addPage(1, 'Notes');
  const parent = graph.addBlock(2, 1, 'Budget');
  const child = graph.addBlock(3, 1, 'Launch', { parent, parentId: 2 });
  const port = Object.assign(graph.port(), { graph: 'DB graph' });
  const { instance } = rag(graph, storage(), { graph: port });
  t.mock.method(lexical, 'search', async () => []);
  await instance.rebuild();
  const cloud = async () => (await instance.search('launch', { locality: 'cloud' })).map((hit) => hit.uuid);
  assert.ok((await cloud()).includes(uuid(2)));
  child.tags = [{ id: 99, title: 'private', ident: null }];
  assert.deepEqual(await cloud(), [], 'before refresh, the stale parent vector is rejected');
  await instance.refresh([uuid(3)]);
  assert.deepEqual(await cloud(), []);
  assert.ok((await instance.search('launch', { locality: 'local' })).some((hit) => hit.uuid === uuid(2)));
  assert.equal((await instance.search('budget', { locality: 'cloud' }))[0]?.uuid, uuid(2));
});

test('fallback rarity and candidate selection ignore hidden matches', async () => {
  const graph = new FakeGraph();
  graph.addPage(1, 'Notes');
  for (let id = 2; id < 105; id++) {
    graph.addBlock(id, 1, 'Quartz secret', { tags: [{ id: 999, title: 'private', ident: null }] });
  }
  graph.addBlock(105, 1, 'Quartz on desk');
  const reader = graph.port();
  const chunker = new RagChunker(
    { reader: reader as never, policy: new Policy({ deny: [], allow: [] }), ensureGraph: async () => {} },
    { locality: 'cloud', hash: (text) => text },
  );
  const matches = await exactMatches('quartz', reader, { chunker });
  assert.deepEqual([...matches.words], [[uuid(105), 1]]);
});

test('old local-only vectors are never assumed safe for cloud and a rebuild reuses unchanged embeddings', async () => {
  const graph = sampleGraph();
  const store = storage();
  await rag(graph, store).instance.rebuild();
  for (const [key, value] of store.values) {
    store.values.set(key, value.replaceAll('"view":"both",', '').replace('"privacyViews":true,', ''));
  }
  const { instance, embedded } = rag(graph, store);
  assert.equal(await instance.isOutdated(), true);
  assert.deepEqual(await instance.search('launch', { locality: 'cloud' }), []);
  embedded.length = 0;
  await instance.rebuild();
  assert.equal(embedded.length, 0);
  assert.equal(await instance.isOutdated(), false);
  assert.equal((await instance.search('launch', { locality: 'cloud' }))[0]?.uuid, uuid(11));
});
