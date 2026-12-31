import assert from 'node:assert/strict';
import { PAUSED_FEATURES } from '../../core/src/contracts/paused-features.ts';
import { JOURNAL_SUMMARIES } from '../../core/src/journal/journal-summaries-tool.ts';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { TOOL_EXAMPLES } from '../../core/src/tools/tool-examples-constants.ts';
import { toolsForContext, withExamples } from '../../core/src/tools/tool-examples.ts';
import { buildGraph } from '../src/application/orchestrator-runtime/index.ts';
import { dataPaths, defaultConfig, mergeConfig } from '../src/configuration/orchestrator-configuration/index.ts';

type Schema = {
  type?: string;
  properties?: Record<string, Schema>;
  required?: string[];
  items?: Schema;
  enum?: unknown[];
  additionalProperties?: boolean;
};

function typeOf(value: unknown): string {
  if (Array.isArray(value)) return 'array';
  return Number.isInteger(value) ? 'integer' : typeof value;
}

/** The part of JSON Schema that our tools use. */
function problems(value: unknown, schema: Schema, place: string): string[] {
  const found: string[] = [];
  const kind = typeOf(value);
  if (schema.type && schema.type !== kind && !(schema.type === 'number' && kind === 'integer')) {
    return [`${place} is ${kind}, not ${schema.type}`];
  }
  if (schema.enum && !schema.enum.includes(value)) found.push(`${place} is not one of the allowed values`);
  if (Array.isArray(value)) {
    value.forEach((item, index) => found.push(...problems(item, schema.items ?? {}, `${place}[${index}]`)));
  } else if (kind === 'object') {
    const fields = value as Record<string, unknown>;
    for (const key of schema.required ?? []) if (!(key in fields)) found.push(`${place}.${key} is missing`);
    for (const [key, field] of Object.entries(fields)) {
      const known = schema.properties?.[key];
      if (known) found.push(...problems(field, known, `${place}.${key}`));
      else if (schema.additionalProperties === false) found.push(`${place}.${key} does not exist`);
    }
  }
  return found;
}

test('every sample call fits the real tool that it is shown with', async () => {
  const folder = await mkdtemp(join(tmpdir(), 'tool-examples-'));
  try {
    const graph = buildGraph(mergeConfig(defaultConfig(), { graph: 'AI Sandbox', writeGraphs: ['AI Sandbox'] }), {
      paths: dataPaths(folder),
      ownBlocks: { list: async () => new Set(), add: async () => {} },
    });
    const tools = new Map([...graph.tools, ...(graph.localTools ?? [])].map((tool) => [tool.name, tool]));
    for (const [name, examples] of Object.entries(TOOL_EXAMPLES)) {
      if (PAUSED_FEATURES.journalSummaries && name === JOURNAL_SUMMARIES) continue;

      const tool = tools.get(name);
      assert.ok(tool, `${name} is not a tool`);
      for (const example of examples) assert.deepEqual(problems(example, tool.inputSchema as Schema, name), []);
      assert.match(withExamples(tool).description, /Example arguments: \{/);
    }
  } finally {
    await rm(folder, { recursive: true, force: true });
  }
});

test('a tool with the same name but other arguments gets no sample that it would refuse', () => {
  const tool = {
    name: 'create_task',
    kind: 'write' as const,
    description: 'Make a task.',
    inputSchema: { type: 'object', properties: { block_ref: { type: 'string' } }, required: ['block_ref'] },
    label: () => '',
    run: async () => '',
  };
  assert.equal(withExamples(tool as never).description, 'Make a task.');
});

test('a model with a small context gets the tools without sample calls', () => {
  const plain = {
    name: 'list_nodes',
    kind: 'read' as const,
    description: 'Lists notes.',
    run: async () => ({ text: '' }),
  };
  const inputSchema = { type: 'object', properties: { tags: {}, properties: {} } };
  const tool = withExamples({ ...plain, inputSchema } as never);
  assert.match(tool.description, /Example arguments: \{"tags"/);
  assert.equal(toolsForContext([tool], 32_768)[0]?.description, tool.description);
  assert.equal(toolsForContext([tool], 8_192)[0]?.description, 'Lists notes.');
});
