import { chainOf } from '../../../core/src/graph/graph-entities.ts';
import type { GNode, PropertyInfo } from '../../../core/src/graph/graph-entities.ts';
import type { GraphPort } from '../../../core/src/contracts/graph-port.ts';
import { ACCESS_PROPERTY } from '../../../core/src/policy/privacy-policy.ts';
import type { Policy } from '../../../core/src/policy/privacy-policy.ts';

const LOCAL_ONLY = 'local-only';
const REPLY_LABEL = 'AI:';
const NOT_MARKED = `The answer was not written, because it could not be marked ${ACCESS_PROPERTY}:: ${LOCAL_ONLY}.`;

export type ReplyEditor = {
  /** Adds a child block and returns its UUID. */
  insertChild(parentUuid: string, text: string): Promise<string | null>;
  setProperty(uuid: string, property: string, value: string): Promise<void>;
  updateText(uuid: string, text: string): Promise<void>;
  remove(uuid: string): Promise<void>;
};

export type LocalReplyDependencies = {
  editor: ReplyEditor;
  graph: Pick<GraphPort<GNode, PropertyInfo>, 'properties' | 'dropPropertyCache' | 'byUuids'>;
  policy: Pick<Policy, 'evaluate'>;
};

/**
 * Writes a browser-local model's @ai answer under the note. The model may have read private notes,
 * so the block is marked local-only first and gets its text only once the mark is there: no cloud
 * model can read the answer in between.
 */
export async function writeLocalReply(
  { editor, graph, policy }: LocalReplyDependencies,
  sourceUuid: string,
  text: string,
): Promise<void> {
  const uuid = await editor.insertChild(sourceUuid, REPLY_LABEL);
  if (!uuid) throw new Error('Logseq did not add a block for the answer.');

  try {
    await editor.setProperty(uuid, await accessPropertyName(graph), LOCAL_ONLY);
    if (!(await isHiddenFromCloud({ graph, policy }, uuid))) throw new Error(NOT_MARKED);

    await editor.updateText(uuid, `${REPLY_LABEL} ${text}`);
  } catch (error) {
    await editor.remove(uuid).catch(() => undefined);
    throw error;
  }
}

/** The user's own property when the graph has one. Otherwise Logseq makes one with this name. */
async function accessPropertyName(graph: LocalReplyDependencies['graph']): Promise<string> {
  const properties = [...(await graph.properties()).values()];
  return properties.find((property) => property.title.toLowerCase() === ACCESS_PROPERTY)?.ident ?? ACCESS_PROPERTY;
}

async function isHiddenFromCloud(
  { graph, policy }: Pick<LocalReplyDependencies, 'graph' | 'policy'>,
  uuid: string,
): Promise<boolean> {
  // The mark may have just created the property, so the list from before it is no use.
  graph.dropPropertyCache();
  const [node] = await graph.byUuids([uuid]);
  return node !== undefined && policy.evaluate({ node, chain: chainOf(node) }).visibility !== 'cloud';
}
