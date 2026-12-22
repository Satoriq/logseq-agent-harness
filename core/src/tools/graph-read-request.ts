import { chainOf } from '../graph/graph-entities.ts';
import type { GNode } from '../graph/graph-entities.ts';
import type { ToolContext, ToolDef, ToolOutput } from '../contracts/tool.ts';
import { PANEL_ONLY_PAGES } from '../contracts/chat-memory.ts';
import { displayText } from '../shared/text-format.ts';
import { MAX_QUOTED_TEXT_CHARS } from '../shared/text-limits.ts';
import { guardedRead } from './graph-read-guard.ts';
import type { PropertyView, ReadToolDeps } from './graph-read-contracts.ts';
import { GraphReadCollector, OUTPUT_TRUNCATED_NOTE, clipText } from './graph-read-rendering.ts';
import type { GraphReadSession } from './graph-read-rendering.ts';
import { argBool } from './tool-contracts.ts';

/** Linked blocks looked at for one read, to find the images among them. */
const MAX_LINKED_FILES = 40;

/** What every graph read tool shares: one request object, its options, and common schema parts. */

export const MAX_STANDARD_RESULTS = 50;
export const MAX_DISCOVERY_RESULTS = 100;
export const PROPERTIES_ARG = {
  type: 'boolean',
  description: 'Include property values, not only their names.',
} as const;

const SEARCHED = {
  projectChat:
    " Only the notes of this chat's project were searched. If it may be elsewhere, say so: the user can widen the search under Context.",
  limitedApp: ' This connection reaches only the notes of its project.',
} as const;

/** UUIDs are useful only as a handle for a follow-up read or an exact edit, not ordinary reading. */
export const IDS_ARG = {
  type: 'boolean',
  description: 'Add block IDs for an exact follow-up. Default: only in search results.',
} as const;

export type ReadRequest = GraphReadSession & { args: Record<string, unknown>; toolContext: ToolContext };
export type ReadOperation = (request: ReadRequest) => Promise<ToolOutput>;

/** What a connected app never gets, whatever the privacy lists say. */
export function withheldFrom({ client }: ToolContext, { panelOnlyPages }: ReadToolDeps): readonly string[] {
  return client ? (panelOnlyPages ?? PANEL_ONLY_PAGES) : [];
}

/** Checks the open graph, then runs the read with a fresh collector for the requester's locality. */
export function readRun(dependencies: ReadToolDeps, operation: ReadOperation): ToolDef['run'] {
  return (args, toolContext) =>
    guardedRead(dependencies, async () => {
      const { project } = toolContext;
      const collector = new GraphReadCollector(dependencies.policy, toolContext.locality, {
        budget: toolContext.toolChars,
        limit: project?.isLimit ? await project.members() : undefined,
        withheldPages: withheldFrom(toolContext, dependencies),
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

  return project.isLimit ? SEARCHED.limitedApp : SEARCHED.projectChat;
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
  const images = await dependencies.assetImages([...nodes, ...files]).catch(() => []);
  return images.length > 0 ? { ...output, images } : output;
}

/** An untrusted argument, short enough for an activity label. */
export function quotedArgument(value: unknown, maxChars = MAX_QUOTED_TEXT_CHARS): string {
  return `"${clipText(displayText(value), maxChars)}"`;
}
