import assert from 'node:assert/strict';
import { test } from 'node:test';
import { shutdown } from '../src/http/orchestrator-http-server/index.ts';
import { FakeOllama } from './fixtures/fake-ollama.ts';
import { writeRuntime } from './fixtures/worker-runtime.ts';

test('chat offers both searches up front and a disconnected index still allows word search', async (t) => {
  const ollama = new FakeOllama();
  const w = await writeRuntime(await ollama.start(), undefined, { withPlans: true });
  t.after(async () => {
    await shutdown(w.rt.server);
    await ollama.stop();
  });
  const { id } = (await w.api('POST', '/v1/chats', { title: 'Apples' })).json.chat;
  const searches = ['search_knowledge', 'search_blocks'];
  ollama.script = [
    { toolCalls: searches.map((name) => ({ name, arguments: { query: 'apples' } })) },
    { content: 'Red.' },
  ];
  const turn = await w.rt.turns.start(id, {
    text: 'What color are apples?',
    providerId: 'ollama',
    model: 'gemma4:12b',
    effort: 'auto',
    contextUuids: [],
  });
  await turn.done;

  const [first, second] = ollama.chats;
  const system = first.messages.find(({ role }: { role: string }) => role === 'system').content;
  assert.match(system, /for every question, including general knowledge questions,.*always call both/);
  assert.match(system, /Cross-check relevant notes against your general knowledge/);
  assert.match(system, /If they disagree, explain the conflict/);
  assert.match(system, /If no relevant notes turn up, say so and answer from general knowledge/);
  assert.match(system, /always call both `search_knowledge` and `search_blocks` first/);
  assert.match(system, /Unless you look for an exact name, code or quote, call `search_knowledge` once more/);
  assert.match(system, /Wait for all results/);
  assert.doesNotMatch(JSON.stringify(first.messages), /Apples are red/);
  const offered = first.tools.map((tool: { function: { name: string } }) => tool.function.name);
  for (const name of searches) assert.ok(offered.includes(name), name);

  const results = second.messages.filter(({ role }: { role: string }) => role === 'tool');
  assert.deepEqual(
    results.map(({ tool_name }: { tool_name: string }) => tool_name),
    searches,
  );
  assert.match(results[0].content, /needs Logseq open/);
  assert.match(results[1].content, /Apples are red/);
});
