import * as queries from '../../core/src/graph/sdk-graph-queries.ts';
import { isRecord } from '../../core/src/shared/guards.ts';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { GraphError, PROPERTIES_QUERY } from '../../core/src/graph/graph-query.ts';
import { normalizeSdkEntity, sdkResultRows, sdkResultTupleCount } from '../../core/src/graph/sdk-result-normalizer.ts';
import {
  SDK_DB_SCHEMA_QUERY,
  SDK_GRAPH_PAGE_SIZE,
  SDK_LEGACY_SCHEMA_QUERY,
  SdkGraphPort,
} from '../src/engine/sdk-graph/index.ts';
import type { SdkDatabase } from '../src/engine/sdk-graph/index.ts';

const UUID = '00000000-0000-4000-8000-000000000002';
const PROPERTY = 'user.property/priority-Ab12cdEf';

type Call = { query: string; inputs: unknown[] };

class FakeSdkDatabase implements SdkDatabase {
  readonly calls: Call[] = [];

  async datascriptQuery<T = unknown>(query: string, ...inputs: unknown[]): Promise<T> {
    this.calls.push({ query, inputs });
    if (query === SDK_DB_SCHEMA_QUERY) return [[1]] as T;
    if (query === SDK_LEGACY_SCHEMA_QUERY) return [] as T;
    if (query === PROPERTIES_QUERY) {
      return [
        [
          {
            id: 30,
            ident: `:${PROPERTY}`,
            title: 'Priority',
            type: ':number',
            cardinality: ':db.cardinality/one',
            content: 'this must not reach property parsing',
            'full-title': 'Private property title',
          },
        ],
      ] as T;
    }
    if (query.includes(':block/name ?name')) {
      return [
        [
          {
            id: 1,
            uuid: '00000000-0000-4000-8000-000000000001',
            title: 'Visible page',
            name: String(inputs[0] ?? ''),
            content: 'block body from the host must be ignored',
            'full-title': 'Hidden descendant title',
            [`:${PROPERTY}`]: 4,
          },
        ],
      ] as T;
    }
    if (query.includes('(or [?e :block/uuid')) {
      return [
        [
          {
            id: 2,
            uuid: UUID,
            title: 'Visible block',
            page: { id: 1, title: 'Visible page', 'full-title': 'Page title not exposed' },
            parent: { id: 1, title: 'Visible page', content: 'parent body not exposed' },
            [`:${PROPERTY}`]: 7,
            content: 'secret body',
            'full-title': 'secret full title',
          },
        ],
      ] as T;
    }
    if (query.includes(':block/refs ?p')) return [[3], [4]] as T;
    if (query.includes(':in $ [?e ...]')) return [] as T;
    return [] as T;
  }
}

class LegacySdkDatabase implements SdkDatabase {
  readonly calls: Call[] = [];

  async datascriptQuery<T = unknown>(query: string, ...inputs: unknown[]): Promise<T> {
    this.calls.push({ query, inputs });
    if (query === SDK_DB_SCHEMA_QUERY) return [] as T;
    if (query === SDK_LEGACY_SCHEMA_QUERY) return [[1]] as T;
    throw new Error('legacy graph values must not be read by the DB-schema adapter');
  }
}

class OversizedResultSdkDatabase extends FakeSdkDatabase {
  override async datascriptQuery<T = unknown>(query: string, ...inputs: unknown[]): Promise<T> {
    if (query.includes(':block/refs ?p')) return [[3], [4], [5]] as T;
    return super.datascriptQuery<T>(query, ...inputs);
  }
}

class FailingSdkDatabase extends FakeSdkDatabase {
  readonly #failedQuery: string;
  readonly #failure: Error;

  constructor(failedQuery: string, failure: Error) {
    super();
    this.#failedQuery = failedQuery;
    this.#failure = failure;
  }

  override async datascriptQuery<T = unknown>(query: string, ...inputs: unknown[]): Promise<T> {
    if (query === this.#failedQuery) throw this.#failure;
    return super.datascriptQuery<T>(query, ...inputs);
  }
}

class PagedIndexSdkDatabase implements SdkDatabase {
  readonly calls: Call[] = [];
  readonly pageIds = Array.from({ length: SDK_GRAPH_PAGE_SIZE + 23 }, (_, index) => index + 1);

  async datascriptQuery<T = unknown>(query: string, ...inputs: unknown[]): Promise<T> {
    this.calls.push({ query, inputs });
    if (query === SDK_DB_SCHEMA_QUERY) return [[1]] as T;
    if (query === SDK_LEGACY_SCHEMA_QUERY) return [] as T;
    if (query.includes('(max ?p)')) return [[this.pageIds.at(-1)!]] as T;
    if (query.includes('[(> ?p ?lower)]')) {
      const [lower, upper] = inputs as [number, number];
      return this.pageIds.filter((id) => id > lower && id <= upper).map((id) => [id]) as T;
    }
    return [] as T;
  }
}

test('SDK result normalization keeps only the fixed graph pull surface', () => {
  const normalized = normalizeSdkEntity({
    id: 7,
    title: 'Visible',
    content: 'must be dropped',
    'full-title': 'must be dropped',
    ':user.property/priority-Ab12cdEf': 3,
    parent: { id: 6, title: 'Parent', content: 'must be dropped too' },
    arbitrary: 'must be dropped',
  });
  assert.deepEqual(normalized, {
    'db/id': 7,
    'block/title': 'Visible',
    [PROPERTY]: 3,
    'block/parent': { 'db/id': 6, 'block/title': 'Parent' },
  });
  assert.deepEqual(sdkResultRows([[{ id: 8, title: 'Safe', content: 'not copied' }]]), [
    { 'db/id': 8, 'block/title': 'Safe' },
  ]);
  assert.equal(sdkResultTupleCount({ data: { result: [[1], [2]] } }), 2);
});

test('SDK graph reads bind text, validate UUIDs, and normalize host entities before policy sees them', async () => {
  const db = new FakeSdkDatabase();
  const reader = new SdkGraphPort({ db, graph: 'AI Sandbox' });
  const properties = await reader.properties();
  assert.equal(properties.get(PROPERTY)?.title, 'Priority');

  const injected = 'Visible"] :where [?x :block/title ?secret]';
  const page = await reader.pageByTitle(injected);
  assert.equal(page?.title, 'Visible page');
  assert.deepEqual(page?.props.get('priority'), ['4']);
  assert.doesNotMatch(JSON.stringify(page), /host must be ignored|Hidden descendant|Private property/i);
  const pageCall = db.calls.find((call) => call.query.includes(':block/name ?name')) as Call;
  assert.deepEqual(pageCall.inputs, [injected.toLowerCase()]);
  assert.doesNotMatch(pageCall.query, /block\/title \?secret/);

  const block = (await reader.byUuids([UUID]))[0];
  assert.equal(block?.title, 'Visible block');
  assert.equal(block?.parent?.title, 'Visible page');
  assert.deepEqual(block?.props.get('priority'), ['7']);
  assert.doesNotMatch(JSON.stringify(block), /secret body|secret full title|not exposed/i);
  const uuidCall = db.calls.find((call) => call.query.includes('(or [?e :block/uuid')) as Call;
  assert.match(uuidCall.query, new RegExp(`#uuid "${UUID}"`));
  assert.deepEqual(uuidCall.inputs, []);

  await assert.rejects(
    reader.byUuids(['not-a-uuid']),
    (error: unknown) => error instanceof GraphError && error.code === 'bad-uuid',
  );
});

test('SDK graph reads enforce result safety caps without unsupported Datalog limit syntax', async () => {
  const db = new FakeSdkDatabase();
  const reader = new SdkGraphPort({ db, graph: 'AI Sandbox' });
  await reader.backlinks(1, SDK_GRAPH_PAGE_SIZE + 1);
  const backlinks = db.calls.find((call) => call.query.includes(':block/refs ?p')) as Call;
  assert.doesNotMatch(backlinks.query, /:limit/);
  assert.deepEqual(backlinks.inputs, [1]);
});

test('SDK graph reads fail closed when the host returns more than the requested result cap', async () => {
  const reader = new SdkGraphPort({ db: new OversizedResultSdkDatabase(), graph: 'AI Sandbox' });
  await assert.rejects(
    reader.backlinks(1, 2),
    (error: unknown) => error instanceof GraphError && error.code === 'result-limit',
  );
});

test('SDK query boundaries translate host failures while schema probes keep their existing SDK error boundary', async () => {
  const readFailure = new SdkGraphPort({
    db: new FailingSdkDatabase(PROPERTIES_QUERY, new Error('host read failed')),
    graph: 'AI Sandbox',
  });
  await assert.rejects(
    readFailure.properties(),
    (error: unknown) => error instanceof GraphError && error.code === 'sdk' && error.message === 'host read failed',
  );

  const schemaFailure = new SdkGraphPort({
    db: new FailingSdkDatabase(SDK_DB_SCHEMA_QUERY, new GraphError('result-limit', 'schema probe failed')),
    graph: 'AI Sandbox',
  });
  await assert.rejects(
    schemaFailure.schema(),
    (error: unknown) => error instanceof GraphError && error.code === 'sdk' && error.message === 'schema probe failed',
  );
});

test('native indexing pages through the DB response cap instead of rejecting a normal-sized graph', async () => {
  const db = new PagedIndexSdkDatabase();
  const reader = new SdkGraphPort({ db, graph: 'AI Sandbox' });
  assert.deepEqual(await reader.indexPageIdsComplete(), db.pageIds);
  assert.ok(
    db.calls.filter((call) => call.query.includes('[(> ?p ?lower)]')).length > 1,
    'the oversized first range was split',
  );
});

test('legacy Logseq schema is reported as unavailable without reading block content', async () => {
  const db = new LegacySdkDatabase();
  const reader = new SdkGraphPort({ db, graph: 'Legacy graph' });
  assert.deepEqual(await reader.readiness(), {
    graph: 'Legacy graph',
    properties: 0,
    schema: 'legacy',
    supported: false,
  });
  await assert.rejects(
    reader.properties(),
    (error: unknown) => error instanceof GraphError && error.code === 'unsupported-schema',
  );
  await assert.rejects(
    reader.backlinks(1, 1),
    (error: unknown) => error instanceof GraphError && error.code === 'unsupported-schema',
  );
  assert.equal(
    db.calls.some((call) => call.query === PROPERTIES_QUERY),
    false,
  );
  assert.equal(
    db.calls.some((call) => call.query.includes(':block/refs ?p')),
    false,
  );
});

test('busy morning reviews split creation windows without dropping the midpoint', async () => {
  const db = new FakeSdkDatabase();
  const query = db.datascriptQuery.bind(db);
  db.datascriptQuery = async <T>(source: string, ...inputs: unknown[]): Promise<T> => {
    if (!source.includes(':block/created-at ?at')) return query<T>(source, ...inputs);
    const [start, end] = inputs.map(Number);
    return Array.from({ length: end! - start! }, (_, i) => [start! + i]) as T;
  };
  const reader = new SdkGraphPort({ db, graph: 'AI Sandbox' });
  const count = SDK_GRAPH_PAGE_SIZE + 1;
  assert.deepEqual(
    await reader.blockIdsCreatedBetween(100, 100 + count),
    Array.from({ length: count }, (_, i) => 100 + i),
  );
});

test('exact SDK search recovers from overflow with disjoint ID ranges and bound search text', async () => {
  class Large extends FakeSdkDatabase {
    override async datascriptQuery<T = unknown>(query: string, ...inputs: unknown[]): Promise<T> {
      if (!query.includes(':block/title ?title')) return super.datascriptQuery<T>(query, ...inputs);
      assert.equal(inputs[0], 'orbit');
      if (query.includes('(max ?b)')) return [[501]] as T;
      const [, low = -1, high = 501] = inputs;
      if (inputs.length > 1) assert.match(query, /\?text \?lower \?upper :where/);
      return Array.from({ length: 501 }, (_, index) => [index + 1]).filter(
        ([id]) => id! > Number(low) && id! <= Number(high),
      ) as T;
    }
  }
  const reader = new SdkGraphPort({ db: new Large(), graph: 'AI Sandbox' });
  const ids = await reader.searchBlocks('ORBIT');
  assert.deepEqual(
    ids,
    Array.from({ length: 501 }, (_, index) => index + 1),
  );
});

test('exact SDK word search reads the graph once for all words, and lists more than one page of matches', async () => {
  const queries: { query: string; inputs: unknown[] }[] = [];
  let rows: unknown[] = [];
  class Words extends FakeSdkDatabase {
    override async datascriptQuery<T = unknown>(query: string, ...inputs: unknown[]): Promise<T> {
      if (!query.includes('[?text ...]')) return super.datascriptQuery<T>(query, ...inputs);
      queries.push({ query, inputs });
      return rows as T;
    }
  }
  const reader = new SdkGraphPort({ db: new Words(), graph: 'AI Sandbox' });
  rows = [...Array.from({ length: 600 }, (_, index) => [index + 1, 'orbit']), [7, 'moon"] [?x'], ['8', 'moon'], [9]];
  const found = await reader.blocksWithWords(['orbit', 'moon"] [?x', 'sun']);
  assert.equal(queries.length, 1);
  assert.deepEqual(queries[0]?.inputs, [['orbit', 'moon"] [?x', 'sun']]);
  assert.doesNotMatch(queries[0]?.query ?? '', /moon/u, 'words are inputs, never part of the query');
  assert.equal(found.get('orbit')?.length, 600);
  assert.deepEqual(found.get('moon"] [?x'), [7]);
  assert.equal(found.has('moon'), false, 'a malformed row is dropped');
  rows = Array.from({ length: 20_001 }, (_, index) => [index, 'orbit']);
  await assert.rejects(reader.blocksWithWords(['orbit']), /exceeded the beta response limit/u);
});

test('no fixed query nests a function call: Logseq would compare the call itself and find nothing', () => {
  const sources = Object.values(queries).flatMap((value: unknown) => {
    if (typeof value === 'string') return [value];
    return isRecord(value) && typeof value.source === 'string' ? [value.source] : [];
  });
  assert.ok(sources.length > 10);
  for (const source of sources) assert.doesNotMatch(source, /\[\([^\])]*\(/u);
});
