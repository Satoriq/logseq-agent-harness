/**
 * Offline observations for LOGSEQ-AGENT-RESEARCH.md. Run with Node 26 from the repo root.
 * Uses the project's real ranking, graph reader and read tools, a fake CLI, and invented scores.
 * No DB, LLM, device, network or credentials. Print observations instead of freezing known gaps in CI.
 */
import assert from 'node:assert/strict';
import { GraphReader } from '../../bridge/src/graph/graph-reader/index.ts';
import { Policy } from '../../bridge/src/policy/privacy-policy/index.ts';
import { NoteSources } from '../../bridge/src/rag/note-sources.ts';
import { GraphGuard, readTools } from '../../bridge/src/tools/graph-read-tools.ts';
import { FakeLogseq, sampleEntities } from '../../bridge/test/fixtures/fake-graph.ts';
import { relatedHits } from '../../plugin/src/engine/native-rag/hit-ranking.ts';
import { RAG_MIN_SCORE } from '../../plugin/src/engine/native-rag/native-rag-constants.ts';

const graph = 'AI Sandbox';
const locality = 'cloud';
const uuid = (id) => `10000000-0000-4000-8000-${String(id).padStart(12, '0')}`;

function fixture(blocks) {
  const entities = [...sampleEntities(), ...blocks];
  const fake = new FakeLogseq({ entities, graph });
  const reader = new GraphReader({ graph, run: fake.run });
  const guard = new GraphGuard({ graph, serverList: fake.serverList });
  const policy = new Policy({ deny: [], allow: [] });
  const dependencies = { reader, ensureGraph: () => guard.ensureGraphOpen(), policy };
  const tools = readTools(dependencies);
  async function run(name, args) {
    const tool = tools.find((item) => item.name === name);
    assert.ok(tool);
    return tool.run(args, { locality });
  }
  return { run, dependencies, fake };
}

function block(id, title, extra = {}) {
  return { id, uuid: uuid(id), page: 194, parent: 194, order: String(id), title, ...extra };
}

async function exactSearch() {
  const target = block(1000, 'The label on the third prototype was ORB-71.');
  const hidden = block(1001, 'ORB-71 private control', { tags: [195] });
  const { run } = fixture([target, hidden]);
  const exact = await run('search_blocks', { query: 'ORB-71' });
  assert.doesNotMatch(exact.text, /private control/);
  assert.match(exact.text, /third prototype/);
  const results = [0.2, 0.4, 0.6].map((score) => {
    const hits = [{ uuid: target.uuid, ordinal: 0, score }];
    return {
      syntheticScore: score,
      automatic: relatedHits(hits, { words: [target.uuid] }, RAG_MIN_SCORE.automatic).length,
      requested: relatedHits(hits, { words: [target.uuid] }, RAG_MIN_SCORE.requested).length,
      wholeHeadingControl: relatedHits(hits, { words: [], headings: new Set([target.uuid]) }, RAG_MIN_SCORE.requested)
        .length,
    };
  });
  return { directSearchFoundVisibleOnly: true, results };
}

async function taskList() {
  // The stock fixture already has a task. No CLI status filter is needed.
  const tasks = Array.from({ length: 60 }, (_, i) => block(2000 + i, `Review ${i}`, { status: 'Todo' }));
  const { run, fake } = fixture(tasks);
  const result = await run('list_tasks', { limit: 50, include_ids: true });
  return {
    fixtureTasks: [...fake.byId.values()].filter((entity) => entity.status).length,
    renderedTasks: result.text.split('\n').filter((line) => line.startsWith('- ')).length,
    resultLimit: result.resultLimit ?? null,
  };
}

async function propertySearch(targetPosition) {
  // Use a fresh inline property so no other fixture rows have it. Positions are one-based.
  const ident = 'user.property/BatchCode-Ab12cdEf';
  const property = { id: 3000, uuid: uuid(3000), ident, title: 'Batch code', name: 'batch code', ptype: 'string' };
  const rows = Array.from({ length: 501 }, (_, i) =>
    block(3001 + i, `Batch ${i + 1}`, { props: { [ident]: i + 1 === targetPosition ? 'ORBIT' : 'other' } }),
  );
  const { run } = fixture([property, ...rows]);
  const result = await run('find_by_property', { name: property.title, value: 'ORBIT', limit: 50 });
  return {
    targetPosition,
    found: result.text.includes('ORBIT'),
    resultLimit: result.resultLimit ?? null,
    text: result.text,
  };
}

async function pageReads() {
  const blocks = Array.from({ length: 6 }, (_, i) => block(4000 + i, `Prototype ${i} passed its first test.`));
  const { dependencies, fake } = fixture(blocks);
  const sources = new NoteSources(dependencies);
  const refs = blocks.map(({ uuid }) => ({ uuid, ordinal: 0 }));
  const rendered = await sources.render(refs, { locality });
  return {
    samePageRefs: refs.length,
    renderedSources: rendered.sources.length,
    pagePulls: fake.calls.filter((call) => call.options?.query?.includes('[?b :block/page ?pid]')).length,
  };
}

async function childEvidence() {
  const parent = block(5000, 'Who reviewed the orbital label?');
  const children = Array.from({ length: 5 }, (_, i) =>
    block(5001 + i, `Child-${i} ${'x'.repeat(750)}`, { parent: parent.id }),
  );
  const { run } = fixture([parent, ...children]);
  const result = await run('search_blocks', { query: parent.title });
  return {
    childCount: children.length,
    childIdsMarkedSent: children.filter((child) => result.sentUuids.includes(child.uuid)).length,
    childrenInText: children.filter((_, i) => result.text.includes(`Child-${i} `)).length,
    suggestsReadingMore: result.text.includes('more direct children'),
  };
}

console.log(
  JSON.stringify(
    {
      exactSearch: await exactSearch(),
      taskList: await taskList(),
      propertySearch: await Promise.all([500, 501].map(propertySearch)),
      pageReads: await pageReads(),
      childEvidence: await childEvidence(),
    },
    null,
    2,
  ),
);
