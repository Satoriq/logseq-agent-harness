import assert from 'node:assert/strict';
import { afterEach, test } from 'node:test';
import { AGENT_INSTRUCTION_PROPERTY, PROJECT_INSTRUCTIONS_PROPERTY } from '../../core/src/contracts/projects.ts';
import type { GNode, PropertyInfo } from '../../core/src/graph/graph-entities.ts';
import { defaultInstruction } from '../../core/src/projects/project-template.ts';
import { addDefaultInstructions, projectInstructions, saveProjectInstructions } from '../src/app/agent-instructions.ts';
import type { SdkGraphPort } from '../src/engine/sdk-graph/index.ts';

const uuid = (id: number): string => `00000000-0000-4000-8000-${String(id).padStart(12, '0')}`;
const PAGE = 1;
const IDENT = 'plugin.property.logseq-agent-harness/Agentinstruction';
const PROPERTY_UUID = uuid(90);

const property = (title: string, ident = IDENT): PropertyInfo => ({
  ...{ id: 90, ident, title, type: 'default', many: false, builtIn: false, choices: [] },
});
const node = (id: number, title: string, fields: Partial<GNode> = {}): GNode => ({
  ...{ id, uuid: uuid(id), title, name: null, ident: null, pageId: PAGE, parentId: PAGE, order: `a${id}` },
  ...{ journalDay: null, status: null, tags: [], refs: [], props: new Map(), properties: [], parent: null },
  ...{ createdAt: null, updatedAt: null, createdFromProperty: null, ...fields },
});

/** One page in memory, and what is written to it. Like Logseq 2.0.4, it takes the space out of a new property's name. */
function fakeGraph(blocks: readonly GNode[], known: PropertyInfo | null = null) {
  const written: { block: string; ident: string; text: string }[] = [];
  const calls: string[] = [];
  let info = known;
  const graph = {
    byUuids: async () => [node(PAGE, 'Garden', { name: 'garden', pageId: null, parentId: null })],
    pageBlocksWithChainsComplete: async () => blocks,
    properties: async () => new Map(info ? [[info.ident, info]] : []),
    dropPropertyCache: () => undefined,
  } as unknown as SdkGraphPort;
  const Editor = {
    upsertProperty: async (key: string, schema: object) => {
      assert.deepEqual(schema, { type: 'default', cardinality: 'one', hide: true, public: true });
      calls.push('create');
      info = property(key.replaceAll(' ', ''));
      return { uuid: PROPERTY_UUID };
    },
    renamePage: async (id: string, name: string) => {
      calls.push('rename');
      assert.equal(id, PROPERTY_UUID);
      info = property(name);
    },
    upsertBlockProperty: async (block: string, ident: string, text: string | boolean) => {
      if (block === PROPERTY_UUID) {
        assert.equal(ident, 'logseq.property/hide-empty-value');
        assert.equal(text, true);
        calls.push('hide empty');
        return;
      }
      assert.ok(typeof text === 'string');
      written.push({ block, ident, text });
    },
  };
  Reflect.set(globalThis, 'logseq', { Editor });
  return { graph, written, calls };
}

afterEach(() => {
  Reflect.deleteProperty(globalThis, 'logseq');
});

test('fields without a rule get ours; the user’s own rules, own fields and other blocks stay as they are', async () => {
  const own = [{ info: property(AGENT_INSTRUCTION_PROPERTY), values: [] }];
  const { graph, written, calls } = fakeGraph([
    node(10, '## Goals'),
    node(11, 'Meetings', { properties: own }),
    node(12, 'Suppliers'),
    node(13, 'Tasks', { parentId: 12 }),
    node(14, 'Tasks:'),
  ]);
  assert.equal(await addDefaultInstructions(graph, uuid(PAGE)), 2);
  assert.deepEqual(calls, ['create', 'rename', 'hide empty'], 'made once, under the name with the space');
  assert.deepEqual(written, [
    { block: uuid(10), ident: IDENT, text: defaultInstruction('Goals') },
    { block: uuid(14), ident: IDENT, text: defaultInstruction('Tasks') },
  ]);
});

test('a property that is there is used as the user set it up, and a complete page writes nothing', async () => {
  const known = property('agent instruction', 'user.property/agent-instruction-Ab12');
  const first = fakeGraph([node(10, 'Goals')], known);
  assert.equal(await addDefaultInstructions(first.graph, uuid(PAGE)), 1);
  assert.deepEqual([first.calls, first.written[0]?.ident], [[], known.ident]);

  const complete = fakeGraph([node(10, 'Goals', { properties: [{ info: known, values: [] }] })]);
  assert.equal(await addDefaultInstructions(complete.graph, uuid(PAGE)), 0);
  assert.deepEqual([complete.calls, complete.written], [[], []]);
});

const PROJECT_RULES = property(
  PROJECT_INSTRUCTIONS_PROPERTY,
  'plugin.property.logseq-agent-harness/Projectinstructions',
);

/** A project's page. Like Logseq 2.0.4, it keeps the block of the old value when a property gets a new one. */
function fakeProject(texts: readonly string[] = [], known: PropertyInfo[] = []) {
  const calls: string[] = [];
  const infos = [...known];
  let nextId = 20;
  let blocks: GNode[] = [];
  let named: number | null = null;
  const setValue = (text: string): void => {
    named = nextId++;
    blocks.push(node(named, text, { createdFromProperty: PROJECT_RULES.id }));
  };
  texts.forEach(setValue);

  const page = (): GNode => {
    const block = blocks.find(({ id }) => id === named);
    const values = block && [{ text: block.title, raw: block.title, target: null, refs: [], blockId: block.id }];
    return node(PAGE, 'Garden', {
      ...{ name: 'garden', pageId: null, parentId: null },
      properties: values ? [{ info: PROJECT_RULES, values }] : [],
    });
  };
  const graph = {
    byUuids: async (uuids: string[]) => (uuids[0] === uuid(PAGE) ? [page()] : []),
    pageBlocksWithChainsComplete: async () => blocks,
    properties: async () => new Map(infos.map((info) => [info.ident, info])),
    dropPropertyCache: () => undefined,
  } as unknown as SdkGraphPort;
  const Editor = {
    upsertProperty: async (name: string, schema: object) => {
      calls.push(`create ${name} ${JSON.stringify(schema)}`);
      infos.push(PROJECT_RULES);
      return { uuid: PROPERTY_UUID };
    },
    renamePage: async () => undefined,
    removeBlock: async (id: string) => {
      calls.push(`remove ${blocks.find((block) => block.uuid === id)?.title}`);
      blocks = blocks.filter((block) => block.uuid !== id);
    },
    upsertBlockProperty: async (owner: string, ident: string, text: string) => {
      calls.push(`set ${text}`);
      assert.deepEqual([owner, ident], [uuid(PAGE), PROJECT_RULES.ident]);
      setValue(text);
    },
  };
  Reflect.set(globalThis, 'logseq', { Editor });
  return { graph, calls, add: (block: GNode) => void blocks.push(block), left: () => blocks.map(({ title }) => title) };
}

test('the first instructions of a project make a property that its page doesn’t show, not the one for fields', async () => {
  const { graph, calls } = fakeProject([], [property(AGENT_INSTRUCTION_PROPERTY)]);
  assert.equal(await projectInstructions(graph, uuid(PAGE)), '');

  await saveProjectInstructions(graph, uuid(PAGE), 'Answer in Ukrainian.\nUse metric units.');
  assert.deepEqual(calls, [
    `create ${PROJECT_INSTRUCTIONS_PROPERTY} {"type":"default","cardinality":"one","hide":true,"public":false}`,
    'set Answer in Ukrainian.\nUse metric units.',
  ]);
  assert.equal(await projectInstructions(graph, uuid(PAGE)), 'Answer in Ukrainian.\nUse metric units.');
});

test('new instructions replace every earlier text, the same ones write nothing, and an empty text removes them', async () => {
  const { graph, calls, add, left } = fakeProject(['An old rule', 'Be brief.'], [PROJECT_RULES]);
  add(node(40, 'A note of the project'));
  add(node(41, 'With examples', { parentId: 21 }));
  assert.equal(await projectInstructions(graph, uuid(PAGE)), 'Be brief.\n- With examples');

  await saveProjectInstructions(graph, uuid(PAGE), 'Be brief.\n- With examples');
  assert.deepEqual(calls, []);

  await saveProjectInstructions(graph, uuid(PAGE), 'Be kind.');
  assert.deepEqual(calls, ['remove An old rule', 'remove Be brief.', 'set Be kind.']);
  assert.equal(await projectInstructions(graph, uuid(PAGE)), 'Be kind.');

  await saveProjectInstructions(graph, uuid(PAGE), '');
  assert.equal(await projectInstructions(graph, uuid(PAGE)), '');
  assert.deepEqual(left(), ['A note of the project', 'With examples']);
});

test('instructions of a page that is not in the open graph are an error, never an empty text', async () => {
  const { graph, calls } = fakeProject(['Be brief.'], [PROJECT_RULES]);
  await assert.rejects(projectInstructions(graph, uuid(5)), /not found/);
  await assert.rejects(saveProjectInstructions(graph, uuid(5), 'Be kind.'), /not found/);
  assert.deepEqual(calls, []);
});
