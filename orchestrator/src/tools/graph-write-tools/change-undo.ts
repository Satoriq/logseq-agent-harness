import type { GNode } from '../../graph/graph-entities/index.ts';
import { STATUS_IDENT, TAGS_IDENT } from '../../graph/graph-idents.ts';
import type { BlockGuard, BlockOperation } from '../logseq-cli/index.ts';
import type { WriteCall } from './approval-flow.ts';
import type { BlockEdit } from './block-edit.ts';
import { propertyText } from './live-check.ts';
import { PageTree } from './page-tree.ts';
import { readStored, restoreProperty, type StoredBlock } from './property-restore.ts';

/** Takes a change back exactly, or refuses because you changed the same notes since. */
export type Undo = () => Promise<void>;

const EDITED_SINCE = 'This was changed again since, so it was left as it is.';
const NOT_CONFIRMED = 'Logseq did not take the change back. Look at the notes first.';

export function uuidOf({ uuid }: GNode): string {
  return (uuid as string).toLowerCase();
}

function byUuid(nodes: readonly GNode[]): Map<string, GNode> {
  return new Map(nodes.flatMap((node) => (node.uuid ? [[uuidOf(node), node] as const] : [])));
}

/** Runs the batch of an Undo. Its guards refuse it when a text changed in the last moment. */
export async function applyUndo(
  { writer }: Pick<WriteCall, 'writer'>,
  batch: { guards: readonly BlockGuard[]; operations: readonly BlockOperation[] },
): Promise<void> {
  const outcome = await writer.applyBatch(batch);
  if (outcome === 'outdated') throw new Error(EDITED_SINCE);
  if (outcome === 'unavailable') throw new Error(NOT_CONFIRMED);
}

export function refuseEdited(isEdited: boolean): void {
  if (isEdited) throw new Error(EDITED_SINCE);
}

export function requireConfirmed(isConfirmed: boolean): void {
  if (!isConfirmed) throw new Error(NOT_CONFIRMED);
}

function touchedProperties({ sets, removals }: BlockEdit): string[] {
  return [...sets.map(({ info }) => info.ident), ...removals.map(({ ident }) => ident)];
}

function tagIds(node: GNode): string {
  return node.tags
    .map(({ id }) => id)
    .toSorted((left, right) => left - right)
    .join();
}

function isSameNote(first: GNode, second: GNode, properties: readonly string[]): boolean {
  return (
    first.title === second.title &&
    first.status === second.status &&
    tagIds(first) === tagIds(second) &&
    properties.every((ident) => propertyText(first, ident) === propertyText(second, ident))
  );
}

/** Tags first: a block must be a task to have a status, and must be none any more before it loses it. */
function restoreEdit(before: StoredBlock, after: GNode, properties: readonly string[]): BlockOperation[] {
  const { node } = before;
  const uuid = uuidOf(node);
  const wasThere = new Set(node.tags.map(({ id }) => id));
  const isThere = new Set(after.tags.map(({ id }) => id));
  return [
    ...(node.title === after.title ? [] : [{ kind: 'save-text' as const, uuid, text: node.title }]),
    ...after.tags
      .filter(({ id }) => !wasThere.has(id))
      .map(({ id }) => ({ kind: 'remove-value' as const, uuid, ident: TAGS_IDENT, id })),
    ...node.tags
      .filter(({ id }) => !isThere.has(id))
      .map(({ id }) => ({ kind: 'set-property' as const, uuid, ident: TAGS_IDENT, value: { id } })),
    ...properties
      .filter((ident) => propertyText(node, ident) !== propertyText(after, ident))
      .flatMap((ident) => [{ kind: 'remove-property' as const, uuid, ident }, ...restoreProperty(before, ident)]),
  ];
}

/**
 * Call it before the edits are written, and the result after them. Nothing is offered when an edit added a privacy
 * mark: taking that away is yours to do by hand.
 */
export async function prepareEditUndo(
  { writer, notes }: WriteCall,
  edits: readonly BlockEdit[],
): Promise<() => Promise<Undo | undefined>> {
  const canUndo = writer.canBatch && edits.every(({ access }) => access === null);
  if (!canUndo) return () => Promise.resolve(undefined);

  const before = await readStored(
    writer,
    edits.map(({ node }) => node),
  );
  const uuids = before.map(({ node }) => uuidOf(node));
  const touched = new Map(edits.map((edit) => [uuidOf(edit.node), [...touchedProperties(edit), STATUS_IDENT]]));
  const read = async (): Promise<Map<string, GNode>> => byUuid(await notes.reader.byUuids(uuids));

  return async () => {
    const after = await read();

    return async () => {
      const live = await read();
      const isSame = uuids.every((uuid) => {
        const [now, then] = [live.get(uuid), after.get(uuid)];
        return now && then && isSameNote(now, then, touched.get(uuid) ?? []);
      });
      refuseEdited(!isSame);

      await applyUndo(
        { writer },
        {
          guards: uuids.map((uuid) => ({ uuid, text: after.get(uuid)?.title ?? '' })),
          operations: before.flatMap((block) =>
            restoreEdit(block, after.get(uuidOf(block.node)) as GNode, touched.get(uuidOf(block.node)) ?? []),
          ),
        },
      );
      const restored = await read();
      requireConfirmed(before.every(({ node }) => restored.get(uuidOf(node))?.title === node.title));
    };
  };
}

type Outline = { roots: GNode[]; all: GNode[] };

/** The blocks with everything under them. Null when one of them is gone. */
export async function outlineOf(
  { notes }: Pick<WriteCall, 'notes'>,
  uuids: readonly string[],
): Promise<Outline | null> {
  const nodes = await notes.reader.byUuids(uuids);
  if (nodes.length !== uuids.length) return null;

  const ids = new Set(nodes.map(({ id }) => id));
  const roots = nodes.filter(({ parentId }) => parentId === null || !ids.has(parentId));
  const trees = new Map<number, PageTree>();

  for (const { pageId } of roots) {
    if (pageId !== null && !trees.has(pageId)) trees.set(pageId, await PageTree.read(notes.reader, pageId));
  }

  const all = roots.flatMap((root) => [
    root,
    ...(trees.get(root.pageId ?? -1)?.descendants({ node: root, chain: [] }) ?? []).map(({ node }) => node),
  ]);
  return { roots, all };
}

function contents({ all }: Outline): string {
  return JSON.stringify(
    all.map((node) => [node.uuid, node.title, node.parentId, node.status, tagIds(node), [...node.props.entries()]]),
  );
}

/** For blocks that a change added: Undo deletes them unless you wrote in them or under them. */
export async function additionUndo(call: WriteCall, uuids: readonly string[]): Promise<Undo | undefined> {
  if (!call.writer.canBatch || uuids.length === 0) return undefined;

  const added = await outlineOf(call, uuids);
  if (!added) return undefined;

  return async () => {
    const live = await outlineOf(call, uuids);
    refuseEdited(!live || contents(live) !== contents(added));

    await applyUndo(call, {
      guards: added.all.map((node) => ({ uuid: uuidOf(node), text: node.title })),
      operations: [{ kind: 'delete', uuids: added.roots.map(uuidOf) }],
    });
    requireConfirmed((await call.notes.reader.byUuids(uuids)).length === 0);
  };
}
