import { quoteText } from '../graph-write-text.ts';
import { argString, ToolInputError } from '../tool-contracts/index.ts';
import type { WriteCall } from './approval-flow.ts';
import type { GraphWriter } from './graph-writer.ts';
import { homeProjectPlace, namedProjectPlace } from './project-place.ts';
import type { PlaceOptions, ProjectHeading, ProjectPlace } from './project-place.ts';

export type InsertPosition = 'last-child' | 'first-child' | 'after';

/** A new block's destination: exactly one of a page or a block. */
export type PlaceInput = { page?: string; parentUuid?: string; position: InsertPosition };

export type InsertPlace = {
  /** Where it goes, as far as that is known before the card is approved. */
  options: PlaceOptions;
  /** Makes a missing heading of a project first, once the card is approved. */
  finalOptions?: (writer: GraphWriter) => Promise<PlaceOptions>;
  /** The card's target line. */
  target: string;
  /** Ends the card title "Add 2 blocks …". */
  summary: string;
  targetUuids: string[];
  /** New children of an AI-tagged block or page don't need their own tag. */
  aiTagTitle: string | null;
};

const MAX_PROJECT_ARGUMENT_CHARS = 300;
const UNDER_BLOCK = { relation: 'under', summary: 'under a block' };
const BLOCK_PLACES: ReadonlyMap<InsertPosition, typeof UNDER_BLOCK> = new Map([
  ['after', { relation: 'after', summary: 'after a block' }],
  ['first-child', { relation: 'as first children of', summary: 'into a block' }],
]);

export function readPosition(placeArguments: Record<string, unknown>, hasParent: boolean): InsertPosition {
  const position = argString(placeArguments, 'position', { required: false, max: 20 }) ?? 'last-child';

  if (position !== 'last-child' && position !== 'first-child' && position !== 'after') {
    throw new ToolInputError('"position" must be last-child, first-child or after');
  }

  if (position === 'after' && !hasParent) throw new ToolInputError('"after" needs "parent_uuid"');

  return position;
}

/** Reads `page` and `parent_uuid`; a message starts with `give` or `each move needs`. */
export function readDestination(
  placeArguments: Record<string, unknown>,
  messageStart: string,
): Omit<PlaceInput, 'position'> {
  const page = argString(placeArguments, 'page', { required: false, max: 300 });
  const parentUuid = argString(placeArguments, 'parent_uuid', { required: false, max: 64 });

  if ((page === undefined) === (parentUuid === undefined)) {
    throw new ToolInputError(`${messageStart} exactly one of "page" or "parent_uuid"`);
  }

  return page === undefined ? { parentUuid: parentUuid as string } : { page };
}

async function pagePlace({ notes, aiTag }: WriteCall, title: string, position: InsertPosition): Promise<InsertPlace> {
  const page = await notes.page(title);
  return {
    options: { 'target-page': page.title },
    target: `page "${page.title}", ${position === 'first-child' ? 'at the top' : 'at the end'}`,
    summary: `to "${page.title}"`,
    targetUuids: page.uuid ? [page.uuid] : [],
    aiTagTitle: aiTag && !aiTag.covers([page]) ? aiTag.title : null,
  };
}

async function blockPlace({ notes, aiTag }: WriteCall, uuid: string, position: InsertPosition): Promise<InsertPlace> {
  const { node, chain } = await notes.block(uuid);
  const { relation, summary } = BLOCK_PLACES.get(position) ?? UNDER_BLOCK;
  return {
    options: { 'target-uuid': (node.uuid as string).toLowerCase() },
    target: `${relation} ${quoteText(node.title)} on page "${chain.at(-1)?.title ?? '?'}"`,
    summary,
    targetUuids: node.uuid ? [node.uuid] : [],
    aiTagTitle: aiTag && !aiTag.covers(position === 'after' ? chain : [node, ...chain]) ? aiTag.title : null,
  };
}

/** A place under a heading of a project, which may not be there yet. */
export async function projectInsertPlace(
  { aiTag }: Pick<WriteCall, 'aiTag'>,
  place: ProjectPlace,
): Promise<InsertPlace> {
  const { page, target } = place;
  return {
    options: await place.previewOptions(),
    finalOptions: (writer) => place.options(writer),
    target,
    summary: `to "${page.title}"`,
    targetUuids: page.uuid ? [page.uuid] : [],
    aiTagTitle: aiTag && !aiTag.covers([page]) ? aiTag.title : null,
  };
}

/** Where new text goes when the call names no place: under this heading of the chat's own project. */
export async function defaultPlace(call: WriteCall, heading: ProjectHeading): Promise<InsertPlace | null> {
  const { page, parent_uuid: parentUuid } = call.toolArguments;
  if (page !== undefined || parentUuid !== undefined) return null;

  const place = await homeProjectPlace(call.notes, call.toolContext, heading);
  return place && projectInsertPlace(call, place);
}

/** A heading of the project named in "project", or else of the project of this chat or connection. */
export async function projectHeading(call: WriteCall, heading: ProjectHeading): Promise<ProjectPlace> {
  const { toolArguments, toolContext, notes } = call;
  const name = argString(toolArguments, 'project', { required: false, max: MAX_PROJECT_ARGUMENT_CHARS });
  const place =
    name === undefined
      ? await homeProjectPlace(notes, toolContext, heading)
      : await namedProjectPlace(notes, toolContext, { name, heading });
  if (!place) throw new ToolInputError('This chat has no project. Name one in "project"; open_project lists them.');

  return place;
}

export async function headingPlace(call: WriteCall, heading: ProjectHeading): Promise<InsertPlace> {
  return projectInsertPlace(call, await projectHeading(call, heading));
}

/** Finds the place, refusing one this model can't see. */
export function resolveInsertPlace(call: WriteCall, { page, parentUuid, position }: PlaceInput): Promise<InsertPlace> {
  return page === undefined ? blockPlace(call, parentUuid as string, position) : pagePlace(call, page, position);
}
