import type { GraphPort } from '../contracts/graph-port.ts';
import type { GNode, PropertyInfo } from './graph-entities.ts';
import type { SdkGraphPort } from './sdk-graph-port.ts';

export type PageReader = Pick<GraphPort<GNode, PropertyInfo>, 'pageByTitle' | 'pageBlocks' | 'byIds'>;

/** For the plugin: the SDK's own page read refuses a page with over 500 blocks, which skills or a project can have. */
export function wholePages(
  graph: Pick<SdkGraphPort, 'pageByTitle' | 'pageBlocksWithChainsComplete' | 'byIds'>,
): PageReader {
  return {
    pageByTitle: (title) => graph.pageByTitle(title),
    pageBlocks: (pageId) => graph.pageBlocksWithChainsComplete(pageId),
    byIds: (ids) => graph.byIds(ids),
  };
}
