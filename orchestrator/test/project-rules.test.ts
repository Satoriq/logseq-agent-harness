import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
import type { TestContext } from 'node:test';
import { shutdown } from '../src/http/orchestrator-http-server/index.ts';
import { withoutProjectRules } from '../src/prompts/project-rules.ts';
import { FakeOllama } from './fixtures/fake-ollama.ts';
import { GARDEN, LIST, uuid } from './fixtures/project-graph.ts';
import { writeRuntime } from './fixtures/worker-runtime.ts';

const PROJECT_HEADING_LINE = /^Projects:$/mu;
const builtIn = await readFile(new URL('../prompts/orchestrator-system-prompt.md', import.meta.url), 'utf8');

test('only the project section leaves the built-in rules', () => {
  const start = builtIn.indexOf('Projects:\n');
  const end = builtIn.indexOf('AI Memory:\n');
  assert.ok(start > 0 && end > start);
  assert.equal(withoutProjectRules(builtIn), (builtIn.slice(0, start) + builtIn.slice(end)).trimEnd());
});

test('edited rules keep everything that is not in the project list', () => {
  assert.equal(
    withoutProjectRules('A\n\nProjects:\n\n- one\n  more\n\n## Safety\n\n- keep'),
    'A\n\n## Safety\n\n- keep',
  );
  assert.equal(withoutProjectRules('A\n\nProjects:\n\n- last'), 'A');
  assert.equal(withoutProjectRules('My own rules about Projects: none.'), 'My own rules about Projects: none.');
});

/** The system prompt that the model got for one message. */
async function systemPromptOf(t: TestContext, project?: string): Promise<string> {
  const ollama = new FakeOllama();
  const w = await writeRuntime(await ollama.start());
  t.after(async () => {
    await shutdown(w.rt.server);
    await ollama.stop();
  });
  const put = (id: number, title: string, place: Record<string, unknown>): void => {
    w.logseq.byId.set(id, { id, uuid: uuid(id), title, ...place } as never);
  };
  put(LIST, 'AI Projects', { name: 'ai projects' });
  put(GARDEN, 'Garden', { name: 'garden' });
  put(601, `[[${uuid(GARDEN)}]]`, { page: LIST, parent: LIST, order: 'a0', refs: [GARDEN] });

  const { id } = (await w.api('POST', '/v1/chats', { title: 'Peat' })).json.chat;
  ollama.script = [{ content: 'OK' }];
  const turn = await w.rt.turns.start(id, {
    ...{ text: 'hello', providerId: 'ollama', model: 'gemma4:12b', effort: 'auto', contextUuids: [] },
    ...(project ? { project } : {}),
  });
  await turn.done;
  return ollama.chats.at(-1).messages.find(({ role }: { role: string }) => role === 'system').content;
}

test('a chat without a project gets no project rules', async (t) => {
  const prompt = await systemPromptOf(t);
  assert.doesNotMatch(prompt, PROJECT_HEADING_LINE);
  assert.match(prompt, /^Safety:$/mu);
});

test('a chat of a project gets them', async (t) => {
  assert.match(await systemPromptOf(t, uuid(GARDEN)), PROJECT_HEADING_LINE);
});
