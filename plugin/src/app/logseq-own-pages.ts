import { SdkGraphPort } from '../engine/sdk-graph/index.ts';
import { activeGraphName } from './logseq-host.ts';

const NO_GRAPH = 'Open a graph in Logseq first.';
const NOT_CREATED = 'Logseq did not create the page.';
const inRecycleBin = (title: string): string =>
  `“${title}” is in Logseq's recycle bin. Restore it there, then try again.`;

export async function activeGraph(): Promise<SdkGraphPort> {
  const graph = await activeGraphName();
  if (graph === null) throw new Error(NO_GRAPH);

  return new SdkGraphPort({ db: logseq.DB, graph });
}

export type OwnPage = { uuid: string; isNew: boolean };

/**
 * A page that the plugin's own features use, such as "AI skills". It is made, empty, when the graph has none.
 * Logseq (2.0.4) answers a name that is in its recycle bin with that deleted page: it comes back as it was.
 */
export async function ensureOwnPage(graph: SdkGraphPort, title: string): Promise<OwnPage> {
  const existing = await graph.pageByTitle(title);
  if (existing?.uuid) return { uuid: existing.uuid, isNew: false };

  const page = await logseq.Editor.createPage(title, {}, { redirect: false, createFirstBlock: false });
  if (!page?.uuid) throw new Error(NOT_CREATED);
  if (await graph.pageByTitle(title)) return { uuid: page.uuid, isNew: true };

  await logseq.Editor.restorePage(page.uuid).catch(() => null);
  if (!(await graph.pageByTitle(title))) throw new Error(inRecycleBin(title));

  return { uuid: page.uuid, isNew: false };
}
