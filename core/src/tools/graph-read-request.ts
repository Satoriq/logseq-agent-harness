import { chainOf } from '../graph/graph-entities.ts';
import type { GNode } from '../graph/graph-entities.ts';
import type { ToolContext, ToolDef, ToolOutput } from '../contracts/tool.ts';
import { PANEL_ONLY_PAGES } from '../contracts/chat-memory.ts';
import { displayText } from '../shared/text-format.ts';
import { UUID_PATTERN } from '../shared/guards.ts';
import { MAX_QUOTED_TEXT_CHARS } from '../shared/text-limits.ts';
import { chatsOfProject, pagesWithoutChats } from './past-chat-access.ts';
import { guardedRead } from './graph-read-guard.ts';
import type { PropertyView, ReadToolDeps } from './graph-read-contracts.ts';
import { GraphReadCollector, OUTPUT_TRUNCATED_NOTE, clipText } from './graph-read-rendering.ts';
import type { GraphReadSession } from './graph-read-rendering.ts';
import { limitProperty } from './input-schema.ts';
import { argBool, argInt } from './tool-contracts.ts';

/** Linked blocks looked at for one read, to find the images among them. */
const MAX_LINKED_FILES = 40;
/** A pasted image is named after its own block, so a link to the file names a note that can be private. */
const IMAGE_FILE_OF_BLOCK = new RegExp(`assets/(${UUID_PATTERN})\\.`, 'gi');

/** What every graph read tool shares: one request object, its options, and common schema parts. */

/** How many results a tool gives at most, and when the model names no number. */
export type ResultLimit = { max: number; fallback: number };
export const RESULT_LIMIT = {
  search: { max: 50, fallback: 20 },
  tasks: { max: 50, fallback: 50 },
  yesterday: { max: 50, fallback: 30 },
  /** Lists of names: one short line each, so a page of results is long. The rest follows at the `Next offset`. */
  names: { max: 200, fallback: 100 },
} as const satisfies Record<string, ResultLimit>;

export function limitArg({ max, fallback }: ResultLimit): Record<string, unknown> {
  return limitProperty(max, `Default ${fallback}`);
}

export function limitOf({ args }: Pick<ReadRequest, 'args'>, { max, fallback }: ResultLimit): number {
  return argInt(args, 'limit', { min: 1, max, fallback });
}

/** How a tool can be told which page is meant. */
export const PAGE_NAME = {
  one: 'Exact page title in any case, or a journal day as YYYY-MM-DD',
  many: 'Exact page titles in any case, or journal days as YYYY-MM-DD',
} as const;
export const PAGE_NAME_ARG = { type: 'string', description: PAGE_NAME.one } as const;

export const PROPERTIES_ARG = {
  type: 'boolean',
  description: 'Also show property values',
} as const;

const SEARCHED = {
  oneProject:
    ' Only the notes of one project were searched. If it may be elsewhere, say so: the user can widen the search under Context.',
  limitedApp: ' This connection reaches only the notes of its project.',
} as const;

/** Ids cost room in an outline, so most reads leave them out until they are asked for. */
export const IDS_ARG = {
  type: 'boolean',
  description: 'Show block ids, needed to change a block',
} as const;

/** For results that are mostly followed by a read of one of the found blocks. */
export const SHOWN_IDS_ARG = { type: 'boolean', description: 'Show block ids (default true)' } as const;

export type ReadRequest = GraphReadSession & { args: Record<string, unknown>; toolContext: ToolContext };
export type ReadOperation = (request: ReadRequest) => Promise<ToolOutput>;

/** The pages that this reader never gets, whatever the privacy lists say. */
export function withheldFrom(
  { client, readsChats, readsLikeChat }: ToolContext,
  { panelOnlyPages }: ReadToolDeps,
): readonly string[] {
  if (client && readsLikeChat !== true) return panelOnlyPages ?? PANEL_ONLY_PAGES;

  return pagesWithoutChats(readsChats);
}

type ReadRunOptions = {
  /** An app that is tied to a project also gets the saved chats of that project. */
  withOwnChats?: boolean;
};

/** Checks the open graph, then runs the read with a fresh collector for the requester's locality. */
export function readRun(
  dependencies: ReadToolDeps,
  operation: ReadOperation,
  { withOwnChats = false }: ReadRunOptions = {},
): ToolDef['run'] {
  return (args, toolContext) =>
    guardedRead(dependencies, async () => {
      const { project } = toolContext;
      const collector = new GraphReadCollector(dependencies.policy, toolContext.locality, {
        budget: toolContext.toolChars,
        limit: project?.isLimit ? await project.members() : undefined,
        withheldPages: withheldFrom(toolContext, dependencies),
        chats: withOwnChats && toolContext.ownChats ? await chatsOfProject(toolContext) : undefined,
      });
      return operation({ dependencies, collector, args, toolContext });
    });
}

export function propertyView({ args, dependencies }: ReadRequest): PropertyView {
  return argBool(args, 'properties', false) ? 'values' : (dependencies.propertyMode ?? 'names');
}

export function wantsIds({ args }: ReadRequest, fallback = false): boolean {
  return argBool(args, 'include_ids', fallback);
}

/** Without this a model would say that a note doesn't exist when it is only outside the project. */
export function searchedPlace({ project }: Pick<ToolContext, 'project'>): string {
  if (!project) return '';

  return project.isLimit ? SEARCHED.limitedApp : SEARCHED.oneProject;
}

export function linesOutput(
  { collector, toolContext }: ReadRequest,
  lines: readonly string[],
  emptyText: string,
): ToolOutput {
  return collector.output(lines.length > 0 ? lines.join('\n') : `${emptyText}${searchedPlace(toolContext)}`);
}

/** Image blocks that these notes link to or show in their text, such as a design under a decision. */
async function linkedFiles(
  { dependencies, collector }: Pick<ReadRequest, 'dependencies' | 'collector'>,
  nodes: readonly GNode[],
): Promise<GNode[]> {
  const links = nodes.flatMap((node) => node.refs).filter((ref) => !ref.isPage);
  const ids = [...new Set(links.map((ref) => ref.id))].slice(0, MAX_LINKED_FILES);
  if (ids.length === 0) return [];

  const targets = await dependencies.reader.byIds(ids);
  return targets.filter((target) => target.assetType !== undefined && collector.canOpen(target, chainOf(target)));
}

function linkedImageBlocks({ title }: GNode): string[] {
  return [...title.matchAll(IMAGE_FILE_OF_BLOCK)].flatMap(([, uuid]) => (uuid ? [uuid.toLowerCase()] : []));
}

/** Leaves out the notes whose text shows the file of an image block that this requester may not open. */
async function withoutHiddenImages(
  { dependencies, collector }: Pick<ReadRequest, 'dependencies' | 'collector'>,
  nodes: readonly GNode[],
): Promise<readonly GNode[]> {
  const uuids = [...new Set(nodes.flatMap(linkedImageBlocks))];
  if (uuids.length === 0) return nodes;

  const blocks = await dependencies.reader.byUuids(uuids);
  const hidden = new Set(
    blocks.filter((block) => !collector.canOpen(block, chainOf(block))).map(({ uuid }) => uuid?.toLowerCase()),
  );
  return nodes.filter((node) => !linkedImageBlocks(node).some((uuid) => hidden.has(uuid)));
}

export async function withImages(
  { dependencies, toolContext, collector }: ReadRequest,
  output: ToolOutput,
  nodes: readonly GNode[],
): Promise<ToolOutput> {
  if (!toolContext.imageOutput || !dependencies.assetImages) return output;
  // The caller can only review text it got: an image from a block that was cut off would come without it.
  if (output.text.endsWith(OUTPUT_TRUNCATED_NOTE)) return output;

  // A missing image never fails the read: the text already answers the question.
  const files = await linkedFiles({ dependencies, collector }, nodes).catch(() => []);
  const shown = await withoutHiddenImages({ dependencies, collector }, [...nodes, ...files]).catch(() => []);
  const images = await dependencies.assetImages(shown).catch(() => []);
  return images.length > 0 ? { ...output, images } : output;
}

/** An untrusted argument, short enough for an activity label. */
export function quotedArgument(value: unknown, maxChars = MAX_QUOTED_TEXT_CHARS): string {
  return `"${clipText(displayText(value), maxChars)}"`;
}
