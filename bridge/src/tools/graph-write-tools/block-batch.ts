import type { GNode, PropertyInfo } from '../../graph/graph-entities/index.ts';
import { STATUS_IDENT, TAGS_IDENT, TASK_CLASS_IDENT } from '../../graph/graph-idents.ts';
import type { BlockOperation } from '../logseq-cli/index.ts';
import type { WriteCall } from './approval-flow.ts';
import type { BlockEdit } from './block-edit.ts';
import { mentionsTag } from '../graph-write-text.ts';
import { findTag, hasTag } from './graph-tags.ts';
import { OutdatedChange, propertyText } from './live-check.ts';

/** One edit as operations for Logseq's graph server. */
type PlannedEdit = { edit: BlockEdit; uuid: string; operations: BlockOperation[] };

export function editUuid({ node }: Pick<BlockEdit, 'node'>): string {
  return (node.uuid as string).toLowerCase();
}

/** Text, tags and status. Other fields need the conversions that only the `logseq` command does. */
function isPlain({ sets, removals, access }: BlockEdit): boolean {
  return sets.length === 0 && removals.length === 0 && access === null;
}

/** Whether anything that this edit replaces is different from what its card showed. */
export function isOutdated(edit: BlockEdit, live: GNode): boolean {
  const { node, content, status, sets, removals } = edit;
  if (content !== null && live.title !== node.title) return true;
  if (status !== null && live.status !== node.status) return true;

  const replaced = [...sets.map(({ info }) => info.ident), ...removals.map(({ ident }) => ident)];
  return replaced.some((ident) => propertyText(live, ident) !== propertyText(node, ident));
}

/** True when the note shows this edit. Logseq skips operations it doesn't know without saying so. */
function isDone({ node, content, status, addTags, removeTags }: BlockEdit, live: GNode): boolean {
  const hasNewText = content === null || content === node.title || live.title !== node.title;
  const hasStatus = status === null || live.status === status.title;
  return (
    hasNewText &&
    hasStatus &&
    addTags.every((name) => hasTag(live.tags, name)) &&
    // A tag that is also in the text stays.
    !removeTags.some((name) => hasTag(live.tags, name) && !mentionsTag(live.title, name))
  );
}

export function statusOperations(
  uuid: string,
  { title }: Pick<NonNullable<BlockEdit['status']>, 'title'>,
  property: PropertyInfo | undefined,
): BlockOperation[] | null {
  const choice = property?.choices.find((candidate) => candidate.title === title);
  if (!choice) return null;

  return [
    { kind: 'set-property', uuid, ident: TAGS_IDENT, value: { ident: TASK_CLASS_IDENT } },
    { kind: 'set-property', uuid, ident: STATUS_IDENT, value: { id: choice.id } },
  ];
}

type TagsByName = ReadonlyMap<string, GNode | undefined>;

/** Each tag once: fifty edits usually add the same one. */
async function findTags({ notes }: WriteCall, edits: readonly BlockEdit[]): Promise<TagsByName> {
  const names = [...new Set(edits.flatMap(({ addTags }) => addTags))];
  return new Map(await Promise.all(names.map(async (name) => [name, await findTag(notes.reader, name)] as const)));
}

/** Null when a part of this edit has to go through the `logseq` command. */
async function planEdit(call: WriteCall, edit: BlockEdit, tags: TagsByName): Promise<PlannedEdit | null> {
  if (!isPlain(edit)) return null;

  const uuid = editUuid(edit);
  const { reader } = call.notes;
  const added = edit.addTags.map((name) => tags.get(name));
  if (added.includes(undefined)) return null;

  const status = edit.status ? statusOperations(uuid, edit.status, (await reader.properties()).get(STATUS_IDENT)) : [];
  if (status === null) return null;

  const removed = edit.node.tags.filter((tag) => isNamed(edit.removeTags, tag.title));
  return {
    edit,
    uuid,
    operations: [
      ...(edit.content === null ? [] : [{ kind: 'save-text' as const, uuid, text: edit.content }]),
      ...removed.map(({ id }) => ({ kind: 'remove-value' as const, uuid, ident: TAGS_IDENT, id })),
      ...added.flatMap((tag) =>
        tag ? [{ kind: 'set-property' as const, uuid, ident: TAGS_IDENT, value: { id: tag.id } }] : [],
      ),
      ...status,
    ],
  };
}

function isNamed(names: readonly string[], title: string): boolean {
  return names.some((name) => name.toLowerCase() === title.toLowerCase());
}

/** `not-written`, `unconfirmed`: the `logseq` command has to do it. Unconfirmed edits may be there in part already. */
export type EditBatchResult = 'written' | 'not-written' | 'unconfirmed';

/**
 * Sends the edits as one batch: all of them are written, or none. The guards make Logseq refuse it when a text
 * changed in the last moment.
 */
export async function applyEditBatch(call: WriteCall, edits: readonly BlockEdit[]): Promise<EditBatchResult> {
  const { writer, notes } = call;
  if (!writer.canBatch) return 'not-written';

  const tags = await findTags(call, edits);
  const planned = await Promise.all(edits.map((edit) => planEdit(call, edit, tags)));
  const plans = planned.filter((plan): plan is PlannedEdit => plan !== null);
  if (plans.length !== edits.length) return 'not-written';

  const guards = plans.flatMap(({ edit, uuid }) => (edit.content === null ? [] : [{ uuid, text: edit.node.title }]));
  const uuids = plans.map(({ uuid }) => uuid);
  const outcome = await writer.applyBatch({ guards, operations: plans.flatMap(({ operations }) => operations) });
  if (outcome === 'outdated') throw new OutdatedChange(uuids);
  if (outcome === 'unavailable') return 'not-written';

  const live = await notes.reader.byUuids(uuids);
  writer.reportBatch(live.map(({ id }) => id));
  const isWritten = plans.every(({ edit, uuid }) => {
    const node = live.find((candidate) => candidate.uuid?.toLowerCase() === uuid);
    return node !== undefined && isDone(edit, node);
  });
  return isWritten ? 'written' : 'unconfirmed';
}
