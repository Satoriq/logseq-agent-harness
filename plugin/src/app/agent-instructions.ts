import { AGENT_INSTRUCTION_PROPERTY, PROJECT_INSTRUCTIONS_PROPERTY } from '../../../core/src/contracts/projects.ts';
import type { GNode } from '../../../core/src/graph/graph-entities.ts';
import { wholePages } from '../../../core/src/graph/whole-pages.ts';
import { hasAgentInstruction, wholeProjectRule } from '../../../core/src/projects/agent-instruction.ts';
import { defaultInstruction } from '../../../core/src/projects/project-template.ts';
import { blockName, NOTHING_HIDDEN } from '../../../core/src/tools/block-text.ts';
import type { SdkGraphPort } from '../engine/sdk-graph/index.ts';
import { logseqWriteEditors } from './logseq-write-editors.ts';

const ERROR = {
  notCreated: (name: string) => `Logseq did not create the property “${name}”.`,
  noPage: 'The page of this project was not found in the graph that is open.',
} as const;

type RuleProperty = { name: string; schema: { type: 'default'; cardinality: 'one'; hide: boolean; public: boolean } };

/** Keep field instructions out of the outline until the user expands hidden properties. */
const FIELD_RULE: RuleProperty = {
  name: AGENT_INSTRUCTION_PROPERTY,
  schema: { type: 'default', cardinality: 'one', hide: true, public: true },
};
/** Not shown on the page: the user reads and changes it in the panel. */
const PROJECT_RULE: RuleProperty = {
  name: PROJECT_INSTRUCTIONS_PROPERTY,
  schema: { type: 'default', cardinality: 'one', hide: true, public: false },
};

async function findProperty(graph: SdkGraphPort, name: string): Promise<string | null> {
  graph.dropPropertyCache();
  const isWanted = ({ title }: { title: string }): boolean => title.trim().toLowerCase() === name.toLowerCase();
  return [...(await graph.properties()).values()].find(isWanted)?.ident ?? null;
}

/**
 * The property's id in this graph. Logseq (2.0.4) takes the space out of a name that a plugin gives a new property,
 * and does so again each time, so the name is put right once, and a property that is there is left as it is.
 */
async function ensureProperty(graph: SdkGraphPort, { name, schema }: RuleProperty): Promise<string> {
  const existing = await findProperty(graph, name);
  if (existing !== null) return existing;

  const created = await logseq.Editor.upsertProperty(name, schema);
  const uuid: unknown = created && Reflect.get(created, 'uuid');
  if (typeof uuid !== 'string') throw new Error(ERROR.notCreated(name));

  await logseq.Editor.renamePage(uuid, name);

  if (name === AGENT_INSTRUCTION_PROPERTY) {
    // The SDK exposes only `hide` in PropertySchema. The second toggle belongs to the property page.
    await logseq.Editor.upsertBlockProperty(uuid, 'logseq.property/hide-empty-value', true);
  }

  const ident = await findProperty(graph, name);
  if (ident === null) throw new Error(ERROR.notCreated(name));

  return ident;
}

/** Gives each field that we know, and that has no rule, our own. Returns how many got one. What is there stays. */
export async function addDefaultInstructions(graph: SdkGraphPort, pageUuid: string): Promise<number> {
  const [page] = await graph.byUuids([pageUuid]);
  if (!page) return 0;

  const missing = (await wholePages(graph).pageBlocks(page.id))
    .filter((block) => block.parentId === page.id && block.createdFromProperty === null && !hasAgentInstruction(block))
    .flatMap((field) => {
      const text = defaultInstruction(blockName(field, NOTHING_HIDDEN));
      return field.uuid === null || text === null ? [] : [{ uuid: field.uuid, text }];
    });
  if (missing.length === 0) return 0;

  const property = await ensureProperty(graph, FIELD_RULE);

  for (const { uuid, text } of missing) {
    await logseqWriteEditors.metadataEditor.upsertBlockProperty(uuid, property, text);
  }

  return missing.length;
}

async function readRule(graph: SdkGraphPort, pageUuid: string): Promise<{ text: string; blocks: GNode[] }> {
  graph.dropPropertyCache();
  const [page] = await graph.byUuids([pageUuid]);
  if (!page) throw new Error(ERROR.noPage);

  return wholeProjectRule(page, await wholePages(graph).pageBlocks(page.id));
}

/** What the user wrote for all chats of the project. */
export async function projectInstructions(graph: SdkGraphPort, pageUuid: string): Promise<string> {
  return (await readRule(graph, pageUuid)).text;
}

/**
 * An empty text takes the instructions away. Logseq (2.0.4) keeps the block of the old value when a property gets a
 * new one, and nothing shows it, so the old text is removed first.
 */
export async function saveProjectInstructions(graph: SdkGraphPort, pageUuid: string, text: string): Promise<void> {
  const current = await readRule(graph, pageUuid);
  if (current.text === text) return;

  const property = text === '' ? null : await ensureProperty(graph, PROJECT_RULE);
  for (const { uuid } of current.blocks) if (uuid !== null) await logseqWriteEditors.blockEditor.removeBlock(uuid);
  if (property !== null) await logseqWriteEditors.metadataEditor.upsertBlockProperty(pageUuid, property, text);
}
