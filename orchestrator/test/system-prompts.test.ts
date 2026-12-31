import assert from 'node:assert/strict';
import { readFile, stat } from 'node:fs/promises';
import { after, before, beforeEach, test } from 'node:test';
import { SYSTEM_PROMPT_IDS, type SystemPromptId } from '../../core/src/contracts/system-prompts.ts';
import { Settings } from '../src/configuration/orchestrator-settings/index.ts';
import { SystemPromptSettings } from '../src/configuration/orchestrator-settings/system-prompt-settings.ts';
import { shutdown } from '../src/http/orchestrator-http-server/index.ts';
import { loadSystemPrompts, promptForMode } from '../src/prompts/system-prompts.ts';
import { FakeOllama } from './fixtures/fake-ollama.ts';
import { writeRuntime } from './fixtures/worker-runtime.ts';
import type { WriteRuntime } from './fixtures/worker-runtime.ts';

const HEADING = /^[A-Z][^\n]*:$/gmu;
const THINKING = 'Thinking together:';
const OWN_HEADINGS = { 'companion-and-tasks': 'Working together:', tasks: 'Getting things done:' } as const;

const ollama = new FakeOllama();
const prompts = await loadSystemPrompts();
let w: WriteRuntime;

const headings = (text: string): string[] => [...text.matchAll(HEADING)].map(([heading]) => heading);
/** The text from the heading after the mode's own section to the end. */
const sharedRules = (text: string): string => text.slice(text.indexOf('Your environment:\n'));
const orchestratorParagraph = (text: string): string | undefined => text.split('\n\n')[1];

const choose = (systemPrompt: unknown) => w.api('POST', '/v1/settings', { systemPrompt });
const instructions = async () => (await w.api('GET', '/v1/instructions')).json;
const saveRules = (rules: string | null, systemPrompt?: unknown) =>
  w.api('POST', '/v1/instructions', { rules, ...(systemPrompt === undefined ? {} : { systemPrompt }) });

/** The system prompt that the model got for one message. */
async function sentPrompt(): Promise<string> {
  ollama.script = [{ content: 'OK' }];
  const { id } = (await w.api('POST', '/v1/chats', { title: 'Peat' })).json.chat;
  const turn = await w.rt.turns.start(id, {
    ...{ text: 'hello', providerId: 'ollama', model: 'gemma4:12b', effort: 'auto', contextUuids: [] },
  });
  await turn.done;
  return ollama.chats.at(-1).messages.find(({ role }: { role: string }) => role === 'system').content;
}

before(async () => {
  w = await writeRuntime(await ollama.start());
});

after(async () => {
  await ollama.stop();
  await shutdown(w.rt.server);
});

beforeEach(async () => {
  for (const id of SYSTEM_PROMPT_IDS) await saveRules(null, id);
  await choose('companion');
});

test('the thinking companion is the file as it is written', async () => {
  const file = await readFile(new URL('../prompts/orchestrator-system-prompt.md', import.meta.url), 'utf8');
  assert.equal(prompts.companion, file);
  assert.ok(headings(file).includes(THINKING));
});

for (const id of ['companion-and-tasks', 'tasks'] as const) {
  test(`"${id}" changes only the opening and the section on thinking together`, () => {
    const text = prompts[id];
    assert.deepEqual(
      headings(text),
      headings(prompts.companion).map((heading) => (heading === THINKING ? OWN_HEADINGS[id] : heading)),
    );
    assert.equal(sharedRules(text), sharedRules(prompts.companion));
    assert.equal(orchestratorParagraph(text), orchestratorParagraph(prompts.companion));
    assert.notEqual(text.split('\n\n')[0], prompts.companion.split('\n\n')[0]);
  });

  test(`"${id}" is no longer than the default, which fills the first request to Claude`, () => {
    assert.ok(prompts[id].length <= prompts.companion.length, `${prompts[id].length} characters`);
  });
}

test('a mode without sections, or a default without the section to replace, is an error and not a half prompt', () => {
  assert.throws(() => promptForMode(prompts.companion, 'Only an opening.'));
  assert.throws(() => promptForMode('Opening.\n\nSafety:\n\n- x\n', 'Opening.\n\nTasks:\n\n- y'));
});

test('text that looks like a replacement pattern stays as it is written', () => {
  const base = 'A\n\nThinking together:\n\n- old\n\nSafety:\n\n- keep\n';
  assert.equal(
    promptForMode(base, "B\n\nTasks:\n\n- $& costs $1 $'\n"),
    "B\n\nTasks:\n\n- $& costs $1 $'\n\nSafety:\n\n- keep\n",
  );
});

test('without a choice the model gets the thinking companion, and a choice counts from the next message', async () => {
  assert.match(await sentPrompt(), /^Thinking together:$/mu);

  const reply = await choose('tasks');
  assert.equal(reply.status, 200);
  assert.equal(reply.json.systemPrompt, 'tasks');
  const tasks = await sentPrompt();
  assert.match(tasks, /^Getting things done:$/mu);
  assert.doesNotMatch(tasks, /^Thinking together:$/mu);
  assert.match(tasks, /^Safety:$/mu);

  await choose('companion-and-tasks');
  assert.match(await sentPrompt(), /^Working together:$/mu);
});

test('an unknown prompt is refused and the choice stays', async () => {
  await choose('tasks');
  for (const bad of ['poet', '', 7, null, ['tasks'], 'toString']) {
    assert.equal((await choose(bad)).status, 400, String(bad));
  }
  assert.equal((await w.api('GET', '/v1/settings')).json.systemPrompt, 'tasks');
  assert.equal((await saveRules('Mine.', 'poet')).status, 400);
  assert.equal((await instructions()).rulesEdited, false);
});

test('the choice is kept in the settings file, and one that this version does not know means the default', async () => {
  await choose('tasks');
  const settings = new Settings({
    file: w.paths.settings,
    graph: null,
    fallback: () => ({ writes: false, edits: false, deletes: false }),
  });
  assert.equal(await settings.systemPrompt.chosen(), 'tasks');
  const file = { read: async () => ({ systemPrompt: 'from-a-newer-version' }), update: async () => undefined };
  assert.equal(await new SystemPromptSettings(file).chosen(), 'companion');
});

test('every prompt keeps its own edit', async () => {
  await saveRules('My companion.');
  await choose('tasks');
  assert.deepEqual(await shown(), { systemPrompt: 'tasks', rulesEdited: false });
  await saveRules('My task assistant.');
  assert.match(await sentPrompt(), /^My task assistant\./u);
  assert.equal(await readFile(w.paths.tasksRules, 'utf8'), 'My task assistant.\n');
  assert.equal((await stat(w.paths.tasksRules)).mode & 0o777, 0o600);

  await choose('companion');
  assert.match(await sentPrompt(), /^My companion\./u);
  await choose('companion-and-tasks');
  assert.deepEqual(await shown(), { systemPrompt: 'companion-and-tasks', rulesEdited: false });
});

test('an edit goes to the prompt that was open in the editor, also after another one was chosen', async () => {
  await choose('tasks');
  const reply = await saveRules('My companion.', 'companion');
  assert.equal(reply.json.systemPrompt, 'companion');
  assert.equal(reply.json.rules, 'My companion.');
  assert.deepEqual(await shown(), { systemPrompt: 'tasks', rulesEdited: false });
  await assert.rejects(stat(w.paths.tasksRules), /ENOENT/);
});

async function shown(): Promise<{ systemPrompt: SystemPromptId; rulesEdited: boolean }> {
  const { systemPrompt, rulesEdited } = await instructions();
  return { systemPrompt, rulesEdited };
}
