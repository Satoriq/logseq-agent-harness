import { compareByOrder } from '../../../../core/src/graph/block-order.ts';
import type { GNode } from '../../graph/graph-entities/index.ts';
import { STATUS_IDENT, TAGS_IDENT } from '../../graph/graph-idents.ts';
import type { BlockOperation } from '../logseq-cli/index.ts';
import type { WriteCall } from './approval-flow.ts';
import { applyUndo, requireConfirmed, uuidOf, type Undo } from './change-undo.ts';
import { readStored, restoreProperties, restoreProperty, type StoredBlock } from './property-restore.ts';

const PLACE_GONE = 'The note that these blocks were in is gone, so they can not go back there.';

/** Of one deleted block. Links beyond this stay plain text after Undo. */
const MAX_LINKING_NOTES = 200;

/** Where a deleted block was: right after another one, or at the top of its parent. */
type FormerPlace = { root: GNode; parent: string; previous: string | null };
/** A note elsewhere that links to a deleted block. Logseq turns such a link into plain text. */
type LinkingNote = { uuid: string; text: string };

export type DeletedBlocks = { roots: readonly GNode[]; all: readonly GNode[] };

async function formerPlaces({ notes }: WriteCall, { roots }: DeletedBlocks): Promise<FormerPlace[] | null> {
  const parents = await notes.reader.byIds([...new Set(roots.flatMap(({ parentId }) => parentId ?? []))]);
  const rootIds = new Set(roots.map(({ id }) => id));
  const places: FormerPlace[] = [];

  for (const parent of parents) {
    const siblings = (await notes.reader.childBlocks([parent.id]))
      .filter(({ createdFromProperty }) => createdFromProperty === null)
      .toSorted(compareByOrder);

    for (const [index, root] of siblings.entries()) {
      if (!rootIds.has(root.id)) continue;

      const previous = siblings[index - 1];
      places.push({ root, parent: uuidOf(parent), previous: previous ? uuidOf(previous) : null });
    }
  }

  return places.length === roots.length ? places : null;
}

async function notesLinkingTo({ notes }: WriteCall, { all }: DeletedBlocks): Promise<LinkingNote[]> {
  const deletedIds = new Set(all.map(({ id }) => id));
  const linking = await Promise.all([...deletedIds].map((id) => notes.reader.backlinks(id, MAX_LINKING_NOTES)));
  const texts = new Map(
    linking
      .flat()
      .filter(({ id, uuid }) => uuid !== null && !deletedIds.has(id))
      .map((node) => [uuidOf(node), node.title]),
  );
  return [...texts].map(([uuid, text]) => ({ uuid, text }));
}

function insertBlocks(places: readonly FormerPlace[], all: readonly GNode[], live: ReadonlySet<string>) {
  const uuidById = new Map(all.map((node) => [node.id, uuidOf(node)]));
  const back = new Set(live);

  return all.map((node): BlockOperation => {
    const uuid = uuidOf(node);
    const place = places.find(({ root }) => root.id === node.id);
    const insert = { kind: 'insert' as const, uuid, text: node.title };
    if (!place) return { ...insert, target: uuidById.get(node.parentId ?? -1) as string, place: 'last-child' };

    const { previous, parent } = place;
    const isAfter = previous !== null && back.has(previous);
    back.add(uuid);
    if (isAfter) return { ...insert, target: previous, place: 'after' };

    return { ...insert, target: parent, place: previous === null ? 'first-child' : 'last-child' };
  });
}

function restoreFields(block: StoredBlock): BlockOperation[] {
  const uuid = uuidOf(block.node);
  return [
    ...block.node.tags.map(({ id }) => ({ kind: 'set-property' as const, uuid, ident: TAGS_IDENT, value: { id } })),
    ...restoreProperty(block, STATUS_IDENT),
    ...restoreProperties(block),
  ];
}

/** Links that still are the plain text Logseq made of them. */
async function repairLinks(
  call: WriteCall,
  before: readonly LinkingNote[],
  after: ReadonlyMap<string, string>,
): Promise<void> {
  const live = await call.notes.reader.byUuids(before.map(({ uuid }) => uuid));
  const untouched = before.filter(({ uuid }) =>
    live.some((node) => uuidOf(node) === uuid && node.title === after.get(uuid)),
  );
  if (untouched.length === 0) return;

  await applyUndo(call, {
    guards: untouched.map(({ uuid }) => ({ uuid, text: after.get(uuid) ?? '' })),
    operations: untouched.map(({ uuid, text }) => ({ kind: 'save-text', uuid, text })),
  });
}

/** Call it before the blocks are deleted, and the result after. They come back with their ids, fields and links. */
export async function prepareDeletionUndo(
  call: WriteCall,
  deleted: DeletedBlocks,
): Promise<() => Promise<Undo | undefined>> {
  const { writer, notes } = call;
  const places = writer.canBatch ? await formerPlaces(call, deleted) : null;
  if (!places) return () => Promise.resolve(undefined);

  const blocks = await readStored(writer, deleted.all);
  const linking = await notesLinkingTo(call, deleted);

  return async () => {
    const after = new Map(
      (await notes.reader.byUuids(linking.map(({ uuid }) => uuid))).map((node) => [uuidOf(node), node.title]),
    );

    return async () => {
      const around = places.flatMap(({ parent, previous }) => [parent, ...(previous ? [previous] : [])]);
      const live = new Set((await notes.reader.byUuids([...new Set(around)])).map(uuidOf));
      if (!places.every(({ parent }) => live.has(parent))) throw new Error(PLACE_GONE);

      await applyUndo(call, {
        guards: [],
        operations: [...insertBlocks(places, deleted.all, live), ...blocks.flatMap(restoreFields)],
      });
      const uuids = deleted.all.map(uuidOf);
      requireConfirmed((await notes.reader.byUuids(uuids)).length === uuids.length);
      await repairLinks(call, linking, after);
    };
  };
}
