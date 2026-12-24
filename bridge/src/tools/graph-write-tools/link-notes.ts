import {
  ARGUMENT_RELATIONS,
  isArgumentRelation,
  noteLinkText,
  relationOf,
} from '../../../../core/src/arguments/argument-links.ts';
import type { ArgumentRelation } from '../../../../core/src/arguments/argument-links.ts';
import { omitUndefined } from '../../../../core/src/shared/objects.ts';
import { plural } from '../../../../core/src/shared/text-format.ts';
import { objectInput } from '../../../../core/src/tools/input-schema.ts';
import { chainOf } from '../../graph/graph-entities/index.ts';
import type { GNode } from '../../graph/graph-entities/index.ts';
import { quoteText } from '../graph-write-text.ts';
import { argString, ToolInputError } from '../tool-contracts/index.ts';
import type { ToolDef } from '../tool-contracts/index.ts';
import type { ApprovalFlow, WriteCall } from './approval-flow.ts';
import { applyInSteps } from './batch-apply.ts';
import { additionUndo } from './change-undo.ts';
import { WRITE_CARD_TITLE } from './graph-write-tools-constants.ts';
import { readDestination, readPosition, resolveInsertPlace } from './insert-place.ts';
import type { InsertPlace, InsertPosition } from './insert-place.ts';
import type { Applied, ApplyOpts, Prepared } from './types.ts';

/** Puts links to notes in other places, on one card. The notes themselves stay where they are, unchanged. */

export const LINK_NOTES = 'link_notes';
const MAX_LINKS = 50;
/** Links to one note that are looked at to find out whether it is in the place already. */
const MAX_KNOWN_LINKS = 200;

const INPUT_SCHEMA: ToolDef['inputSchema'] = objectInput(
  {
    links: {
      type: 'array',
      minItems: 1,
      maxItems: MAX_LINKS,
      items: objectInput(
        {
          note: { type: 'string', description: 'Block uuid of the note to link to' },
          page: { type: 'string', description: 'Title of an existing page to put the link on' },
          parent_uuid: {
            type: 'string',
            description: 'Block uuid to put the link under, such as a heading or a claim',
          },
          position: { type: 'string', enum: ['last-child', 'first-child', 'after'] },
          relation: {
            type: 'string',
            enum: [...ARGUMENT_RELATIONS],
            description: 'What the note does for the claim in "parent_uuid". Leave it out for an ordinary link',
          },
        },
        ['note'],
      ),
    },
  },
  ['links'],
);

type NoteLink = { note: GNode; place: InsertPlace; position: InsertPosition; relation: ArgumentRelation | undefined };

function readRelation(input: Record<string, unknown>): ArgumentRelation | undefined {
  const { relation, parent_uuid: claim, position } = input;
  if (relation === undefined) return undefined;
  if (!isArgumentRelation(relation)) throw new ToolInputError('"relation" must be supports or opposes');

  if (claim === undefined || position === 'after') {
    throw new ToolInputError('A link with "relation" goes under its claim: give the claim in "parent_uuid"');
  }

  return relation;
}

/** Whether this block already is that link in that place. Anywhere on a page counts as on the page. */
function isSameLink({ place, relation }: NoteLink, node: GNode): boolean {
  if (relationOf(node.title) !== (relation ?? null)) return false;

  const [target] = place.targetUuids;
  const above = 'target-page' in place.options ? chainOf(node) : chainOf(node).slice(0, 1);
  return above.some(({ uuid }) => uuid !== null && uuid.toLowerCase() === target?.toLowerCase());
}

/** The same link twice in one place says nothing new, and a second run over a journal must not repeat the first. */
async function refuseRepeated({ notes }: WriteCall, link: NoteLink): Promise<void> {
  const known = await notes.reader.backlinks(link.note.id, MAX_KNOWN_LINKS);

  if (known.some((node) => notes.canSee(node, chainOf(node)) && isSameLink(link, node))) {
    throw new ToolInputError(
      `${quoteText(link.note.title)} is already linked there: ${link.place.target}. Leave that link out.`,
    );
  }
}

async function readLink(call: WriteCall, value: unknown): Promise<NoteLink> {
  if (value === null || typeof value !== 'object') throw new ToolInputError('each link needs "note" and a place');

  const input = value as Record<string, unknown>;
  const relation = readRelation(input);
  const { node: note, chain } = await call.notes.block(argString(input, 'note', { required: true, max: 64 }));
  const position = readPosition(input, input.parent_uuid !== undefined);
  const place = await resolveInsertPlace(call, { ...readDestination(input, 'each link needs'), position });
  const [target] = place.targetUuids;

  if ([note, ...chain].some(({ uuid }) => uuid !== null && uuid.toLowerCase() === target?.toLowerCase())) {
    throw new ToolInputError(
      `${quoteText(note.title)} is already there: the place to link it from is the note itself or above it.`,
    );
  }

  const link = { note, place, position, relation };
  await refuseRepeated(call, link);
  return link;
}

function readLinks({ links }: Record<string, unknown>): unknown[] {
  if (Array.isArray(links) && links.length > 0 && links.length <= MAX_LINKS) return links;

  throw new ToolInputError(`"links" must be a list of 1 to ${MAX_LINKS}`);
}

/** The card: each place once, with what goes there under it. */
function cardText(links: readonly NoteLink[]): string {
  const places = Map.groupBy(links, ({ place }) => place.target);
  return [...places]
    .flatMap(([target, placed]) => [
      `- ${target}`,
      ...placed.map(({ note, relation }) => `  - ${relation ? `${relation}: ` : ''}${quoteText(note.title)}`),
    ])
    .join('\n');
}

async function applyLinks(call: WriteCall, links: readonly NoteLink[], options: ApplyOpts): Promise<Applied> {
  const { writer } = call;
  const uuids: string[] = [];
  await applyInSteps(links, options, async ({ note, place, position, relation }, doneCount) => {
    const added = await writer.apply(
      ['upsert', 'block'],
      {
        ...place.options,
        pos: position === 'after' ? 'sibling' : position,
        content: noteLinkText(note.uuid as string, relation),
      },
      `${doneCount} of ${links.length} links added, then: `,
    );
    uuids.push(...(await writer.resultUuids(added)));
  });
  const summary = `added ${links.length} ${plural(links.length, 'link')}`;
  return {
    ...{ summary, short: summary, created: uuids },
    targetUuids: [...links.flatMap(({ place }) => place.targetUuids), ...uuids],
    ...omitUndefined({ undo: await additionUndo(call, uuids) }),
  };
}

async function prepareLinks(call: WriteCall): Promise<Prepared> {
  const links: NoteLink[] = [];
  for (const value of readLinks(call.toolArguments)) links.push(await readLink(call, value));

  const [first] = links;
  const isOnePlace = links.every(({ place }) => place.target === first?.place.target);
  return {
    approval: {
      tool: LINK_NOTES,
      title: WRITE_CARD_TITLE.linkNotes(links.length),
      target: isOnePlace
        ? (first?.place.target ?? '')
        : `${new Set(links.map(({ place }) => place.target)).size} places`,
      body: { kind: 'blocks', text: cardText(links) },
      warnings: [],
    },
    targetUuids: links.flatMap(({ place }) => place.targetUuids),
    apply: (options) => applyLinks(call, links, options),
  };
}

export function linkNotesTool(approvals: ApprovalFlow): ToolDef {
  return {
    name: LINK_NOTES,
    kind: 'write',
    description:
      'Propose links to existing notes in other places, all on one card. The notes stay where they are and keep their text. Each link names the note and one place: "page" or "parent_uuid", such as the heading it belongs under. ' +
      'With "relation" it records an argument between ordinary notes: the note supports or opposes the claim in "parent_uuid". argument_map reads these links. A link that is already in that place is refused.',
    inputSchema: INPUT_SCHEMA,
    label: ({ links }) =>
      `proposing ${Array.isArray(links) && links.length > 1 ? `${links.length} links` : 'a link'} to notes`,
    run: approvals.runner(LINK_NOTES, prepareLinks),
  };
}
