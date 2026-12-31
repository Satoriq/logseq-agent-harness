import assert from 'node:assert/strict';
import { test } from 'node:test';
import { MAX_SKILL_CHARACTERS, SKILLS_PAGE } from '../../core/src/contracts/skills.ts';
import type { AuditEntry } from '../../core/src/contracts/audit.ts';
import type { GNode } from '../../core/src/graph/graph-entities.ts';
import { Policy } from '../../core/src/policy/privacy-policy.ts';
import { systemSections } from '../../core/src/prompts/system-sections.ts';
import { wholePages } from '../../core/src/graph/whole-pages.ts';
import { listSkills, SkillError } from '../../core/src/skills/skill-page.ts';
import { formatSkills } from '../../core/src/skills/skill-prompt.ts';
import { PLUGIN_ENGINE_CHAT_PROVIDER, PluginEngineChatClient } from '../src/app/plugin-engine-chat-client.ts';
import type { Draft } from '../src/chat/chat-view/composer.ts';
import { newChatTitle, sendInput } from '../src/chat/chat-view/outgoing-message.ts';
import type { ModelControls } from '../src/chat/model-controls/index.ts';
import { filterSkills } from '../src/chat/skill-picker/filter-skills.ts';
import { withSkillWords } from '../src/chat/skill-picker/index.ts';
import type { OrchestratorEvent } from '../src/contracts/plugin-contracts.ts';
import { ContentReview } from '../src/engine/content-review/index.ts';
import { needsRag } from '../src/engine/automatic-note-search.ts';
import { nativeSkills } from '../src/engine/native-read-only-runtime/followed-notes.ts';
import type { PluginEngineNativeReadOnlyRuntime } from '../src/engine/native-read-only-runtime/index.ts';
import type { SdkGraphPort } from '../src/engine/sdk-graph/index.ts';
import { NO_GOALS } from './fixtures/no-goals.ts';

const CHAT_ID = '00000000-0000-4000-8000-0000000000c1';
const TURN_ID = '00000000-0000-4000-8000-0000000000d1';
const PLACE = { chatId: CHAT_ID, turnId: TURN_ID };
const uuid = (id: number): string => `00000000-0000-4000-8000-${String(id).padStart(12, '0')}`;

const BLANK: Omit<GNode, 'id' | 'uuid' | 'title'> = {
  ...{ name: null, ident: null, pageId: null, parentId: null, order: '', journalDay: null, status: null },
  ...{ tags: [], refs: [], props: new Map(), properties: [], parent: null },
  ...{ createdAt: null, updatedAt: null, createdFromProperty: null },
};
const page: GNode = { ...BLANK, id: 1, uuid: uuid(1), title: SKILLS_PAGE, name: SKILLS_PAGE.toLowerCase() };
const block = (id: number, parent: GNode, title: string, fields: Partial<GNode> = {}): GNode => ({
  ...{ ...BLANK, id, uuid: uuid(id), title, pageId: 1, parentId: parent.id, parent, order: `a${id}` },
  ...fields,
});
const review = block(2, page, 'Weekly review\nWhat is done and what is next');
const haiku = block(3, page, 'Haiku');
const blocks = [
  review,
  haiku,
  block(4, review, 'Look at this week.'),
  block(5, review, 'My salary goes last.'),
  block(6, review, 'Never show this.', { props: new Map([['ai-access', ['none']]]) }),
];

/** The page as the SDK gives it. Its plain read refuses many blocks, so using that one fails here. */
const graph = {
  pageByTitle: async (title: string) => (title === SKILLS_PAGE ? page : null),
  pageBlocks: async () => Promise.reject(new Error('over 500 blocks')),
  pageBlocksWithChainsComplete: async () => blocks,
  byIds: async () => [],
  properties: async () => new Map(),
  dropPropertyCache: () => undefined,
} as unknown as SdkGraphPort;

function skillsOf(content: Partial<ConstructorParameters<typeof ContentReview>[0]> = {}) {
  const records: AuditEntry[] = [];
  const audit = { record: async (entry: AuditEntry) => void records.push(entry) };
  const ports = { reader: graph, policy: new Policy({ deny: [], allow: [] }), ensureGraph: async () => {}, audit };
  const checked = new ContentReview({ words: async () => [], audit: () => undefined, ...content });
  return { records, skills: nativeSkills(ports, checked) };
}

test('search finds skills with every word, in the order of the page', async () => {
  const skills = (await listSkills(wholePages(graph))) ?? [];
  assert.deepEqual(skills, [
    { uuid: uuid(2), name: 'Weekly review', description: 'What is done and what is next' },
    { uuid: uuid(3), name: 'Haiku', description: '' },
  ]);
  const found = (search: string): string[] => filterSkills(skills, search).map(({ name }) => name);
  assert.deepEqual(found('  '), ['Weekly review', 'Haiku']);
  assert.deepEqual(found('NEXT  week'), ['Weekly review']);
  assert.deepEqual(found('weekly haiku'), []);
});

test('a message sends skill ids; one with only a skill gets words, a plain title and no note search', () => {
  const controls = {
    ...{ providerId: 'claude', modelId: 'haiku', effortLevel: 'auto', chatOptions: {} },
  } as unknown as ModelControls;
  const skills = [{ uuid: uuid(3), name: 'Haiku' }];
  const typed: Draft = { text: 'About rain', attachments: [], skills };
  assert.equal(withSkillWords(typed), typed);
  const input = sendInput(typed, controls, []);
  assert.deepEqual(input.skills, [uuid(3)]);
  assert.equal(input.retrieved, undefined);
  assert.doesNotMatch(JSON.stringify(input), /Haiku/, 'the engine reads the skill itself');

  const bare = withSkillWords({ text: '', attachments: [], skills });
  assert.equal(bare.text, 'Use the skill I picked.');
  assert.equal(newChatTitle(bare), 'New chat', 'a skill name may be private, and a saved chat shows its title');
  assert.deepEqual(sendInput(bare, controls, []).retrieved, []);
  assert.equal(needsRag(bare.text), false);
  assert.equal('skills' in sendInput({ text: 'Hi', attachments: [] }, controls, []), false);
});

test('a browser-local model gets a skill without its hidden blocks, and the audit has ids only', async () => {
  const { skills, records } = skillsOf();
  const picked = await skills.read([uuid(2)]);
  assert.equal(picked.hiddenCount, 1);
  assert.match(picked.text, /^# Weekly review\nWhat is done and what is next\n- Look at this week\./);
  assert.doesNotMatch(picked.text, /Never show this/);

  await skills.review(picked, { ...PLACE, preview: true });
  assert.deepEqual(records, [], 'a preview sends nothing');
  assert.equal(await skills.review(picked, PLACE), picked.text);
  assert.deepEqual(
    records.map(({ tool, sentUuids, hiddenCount }) => ({ tool, sentUuids, hiddenCount })),
    [{ tool: 'skills', sentUuids: [uuid(2), uuid(4), uuid(5)], hiddenCount: 1 }],
  );
  assert.doesNotMatch(JSON.stringify(records), /week/i);
});

test('banned words in a skill are asked about before a browser-local model gets them', async () => {
  const asked: string[] = [];
  const { skills } = skillsOf({
    words: async () => ['salary'],
    request: async (chatId, turnId, request) => {
      asked.push(request.target);
      return {
        view: { ...request, id: 'card', chatId, turnId, createdAt: 0 },
        decision: { decision: 'reject', reason: 'user' },
      };
    },
  });
  const text = await skills.review(await skills.read([uuid(2)]), PLACE);
  assert.equal(asked.length, 1);
  assert.doesNotMatch(text, /salary/);
  assert.match(text, /Look at this week/);
});

test('only a top-level block of the skills page can be used, and too much text is refused', async () => {
  const { skills } = skillsOf();
  for (const id of [4, 99]) await assert.rejects(skills.read([uuid(id)]), SkillError);

  blocks.push(block(7, haiku, 'x'.repeat(MAX_SKILL_CHARACTERS)));
  await assert.rejects(skills.read([uuid(3)]), /The limit is 100,000, so nothing was sent/);
  blocks.pop();
});

test('the prompt view names the skills part', () => {
  const system = `Rules.\n\n# Instructions for this chat\nBe brief.\n\n${formatSkills('# Haiku').trimEnd()}`;
  assert.deepEqual(
    systemSections(system).map(({ label }) => label),
    ['System rules', 'Chat instructions', 'Skills'],
  );
});

/** A client whose runtime reads real skills and records what reaches the model. */
function clientWith(run: (input: { skills?: string }) => void = () => undefined) {
  const { skills } = skillsOf();
  const inputs: { text: string; skills?: string }[] = [];
  const runtime = {
    skills,
    goals: NO_GOALS,
    turnRunner: {
      run: async (input: { text: string; skills?: string }) => {
        inputs.push(input);
        run(input);
        return { assistant: { id: uuid(9) }, completion: { text: 'Rain falls.' } };
      },
    },
  } as unknown as PluginEngineNativeReadOnlyRuntime;
  const client = new PluginEngineChatClient({
    createRuntime: async () => runtime,
    models: async () => [{ id: 'local:latest', label: 'Local', efforts: ['auto'] }],
    createTurnId: () => TURN_ID,
  });
  const events: OrchestratorEvent[] = [];
  client.subscribe(CHAT_ID, 0, { onEvent: (event) => events.push(event), onState: () => undefined });
  const send = async (ids: number[]): Promise<void> => {
    await client.send(CHAT_ID, {
      ...{ text: 'About rain', provider: PLUGIN_ENGINE_CHAT_PROVIDER, model: 'local:latest', effort: 'auto' },
      context: {},
      skills: ids.map(uuid),
    });
    for (let tick = 0; tick < 10; tick += 1) await new Promise((resolve) => setTimeout(resolve, 0));
  };
  const messages = (type: string): string[] =>
    events.filter((event) => event.type === type).map((event) => String((event.data as { message?: string }).message));
  return { send, inputs, events, messages };
}

test('a browser-local chat passes the skill beside the question and says when a part is hidden', async () => {
  const { send, inputs, messages } = clientWith();
  await send([2]);
  assert.equal(inputs[0]?.text, 'About rain');
  assert.match(inputs[0]?.skills ?? '', /^# Weekly review/);
  assert.deepEqual(messages('notice'), [
    'Your privacy settings hide a part of the skill you picked, so the model got it without that part.',
  ]);
  await send([]);
  assert.equal('skills' in (inputs[1] ?? {}), false, 'a skill is for one message');
});

test('a browser-local chat refuses a missing skill before a turn starts, and names a skill that is too long', async () => {
  const missing = clientWith();
  await assert.rejects(missing.send([99]), /not on the page "AI skills" any more, so nothing was sent/);
  assert.deepEqual([missing.inputs, missing.events], [[], []]);

  const small = clientWith(() => {
    throw new Error('This request needs 2,000 tokens, but browser-local models accept at most 1536.');
  });
  await small.send([3]);
  assert.match(small.messages('error')[0] ?? '', /The skill does not fit into this browser-local model/);
});

test('bundled skills work alongside custom skills without treating their IDs as read blocks', async () => {
  const { BUNDLED_SKILLS } = await import('../../core/src/skills/bundled-skills.ts');
  const { skills } = skillsOf();
  assert.equal(new Set(BUNDLED_SKILLS.map((skill) => skill.uuid)).size, 7);
  for (const skill of BUNDLED_SKILLS) {
    const picked = await skills.read([skill.uuid, uuid(2)]);
    assert.deepEqual(
      picked.skills.map((item) => item.name),
      [skill.name, 'Weekly review'],
    );
    assert.doesNotMatch(picked.text, /\[\[|\(\(/, 'brackets would become a link on the page');
    assert.doesNotMatch(picked.text, /Never show this/);
    assert.deepEqual(picked.sentUuids, [uuid(2), uuid(4), uuid(5)]);
  }
});
