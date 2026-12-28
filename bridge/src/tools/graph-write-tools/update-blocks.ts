import { objectInput } from '../../../../core/src/tools/input-schema.ts';
import { plural } from '../../../../core/src/shared/text-format.ts';
import { quoteText } from '../graph-write-text.ts';
import { ToolInputError } from '../tool-contracts/index.ts';
import type { ToolDef } from '../tool-contracts/index.ts';
import type { ApprovalFlow, WriteCall } from './approval-flow.ts';
import { applyInSteps } from './batch-apply.ts';
import { applyEditBatch, editUuid, isOutdated } from './block-batch.ts';
import { BlockEditPlanner, type BlockEdit } from './block-edit.ts';
import { prepareEditUndo } from './change-undo.ts';
import type { GraphWriter } from './graph-writer.ts';
import { MAX_BLOCK_EDITS } from './graph-write-tools-constants.ts';
import { currentNotes, OutdatedChange, waitWhileTyping } from './live-check.ts';
import { propertyLines, tagsAfter, tagSuffix } from './metadata-preview.ts';
import { metadataOptions } from './property-changes.ts';
import type { Applied, ApplyOpts, Prepared } from './types.ts';
import type { NoteEntry } from './visible-notes.ts';
import { textArg, WRITE_ARG } from './write-args.ts';

const TOOL_NAME = 'update_blocks';

const EDIT_SCHEMA = objectInput(
  {
    uuid: WRITE_ARG.uuid,
    content: textArg('The complete new text of the block. Leave it out to keep the text'),
    add_tags: WRITE_ARG.addTags,
    remove_tags: WRITE_ARG.removeTags,
    set_properties: {
      type: 'object',
      description:
        'Property names with their new values, e.g. {"status": "Done", "priority": "High", "deadline": "2026-11-05 14:00", ' +
        '"rating": 4, "done": true, "project": "[[Alpha]]"}. A property with several values takes the complete new list',
    },
    remove_properties: WRITE_ARG.removeProperties,
  },
  ['uuid'],
);

const INPUT_SCHEMA: ToolDef['inputSchema'] = objectInput(
  {
    edits: {
      type: 'array',
      description: 'One entry for each block',
      minItems: 1,
      maxItems: MAX_BLOCK_EDITS,
      items: EDIT_SCHEMA,
    },
  },
  ['edits'],
);

function readEdits(rawEdits: unknown): unknown[] {
  if (!Array.isArray(rawEdits) || rawEdits.length === 0) {
    throw new ToolInputError(
      '"edits" must be a non-empty list of {uuid, content?, add_tags?, remove_tags?, set_properties?, remove_properties?}',
    );
  }

  if (rawEdits.length > MAX_BLOCK_EDITS) throw new ToolInputError(`at most ${MAX_BLOCK_EDITS} edits per call`);

  return rawEdits;
}

function editDiff(edit: BlockEdit): { before: string; after: string } {
  const { node, content, status, addTags, removeTags } = edit;
  const nextTags = tagsAfter(
    node,
    addTags.map((title) => ({ title, ident: null })),
    removeTags,
  );
  const { before, after } = propertyLines(node, edit);
  const previousStatus = status && node.status ? [`Status:: ${node.status}`] : [];
  const nextStatus = status ? [`Status:: ${status.title}`] : [];

  return {
    before: [`${node.title}${tagSuffix(node.tags)}`, ...previousStatus, ...before].join('\n'),
    after: [`${content ?? node.title}${tagSuffix(nextTags)}`, ...nextStatus, ...after].join('\n'),
  };
}

function changesProperties({ sets, removals, status, access }: BlockEdit): boolean {
  return sets.length > 0 || removals.length > 0 || status !== null || access !== null;
}

function cardTitle(edits: readonly BlockEdit[]): string {
  const editedBlocks = edits.length === 1 ? 'a block' : `${edits.length} blocks`;
  if (edits.some((edit) => edit.content !== null)) return `Edit ${editedBlocks}`;

  const changesTags = edits.some((edit) => edit.addTags.length > 0 || edit.removeTags.length > 0);
  const changed = [changesTags ? 'tags' : '', edits.some(changesProperties) ? 'properties' : ''].filter(Boolean);
  return `Change ${changed.join(' and ')} on ${editedBlocks}`;
}

function cardTarget(edits: readonly BlockEdit[]): string {
  const pages = [...new Set(edits.map((edit) => edit.page))];
  const place = pages.length === 1 ? `on page "${pages[0]}"` : `on ${pages.length} pages`;
  const [edit] = edits;
  return edit && edits.length === 1 ? `${quoteText(edit.node.title)} ${place}` : place;
}

async function applyEdit(writer: GraphWriter, edit: BlockEdit, failurePrefix: string): Promise<void> {
  const uuid = editUuid(edit);
  const changes: Record<string, string> = {
    ...(edit.content === null ? {} : { content: edit.content }),
    ...(await metadataOptions(writer, edit)),
  };

  if (Object.keys(changes).length > 0) {
    await writer.apply(['upsert', 'block'], { uuid, ...changes }, `${failurePrefix}: `);
  }

  if (edit.status) {
    await writer.apply(['upsert', 'task'], { uuid, status: edit.status.token }, `${failurePrefix} (status): `);
  }
}

/** Through the `logseq` command, one after another. Each note is checked again just before its own edit. */
async function applyOneByOne(
  { writer, notes }: WriteCall,
  edits: readonly BlockEdit[],
  { needsCheck, ...applyOptions }: ApplyOpts & { needsCheck: boolean },
): Promise<void> {
  await applyInSteps(edits, applyOptions, async (edit, doneCount) => {
    if (needsCheck) await requireAsOnCard(notes, [edit]);

    await applyEdit(writer, edit, `${doneCount} of ${edits.length} edits applied, then`);
  });
}

async function requireAsOnCard(notes: WriteCall['notes'], edits: readonly BlockEdit[]): Promise<void> {
  const live = await currentNotes(notes, edits.map(editUuid));
  const outdated = edits.filter((edit, index) => isOutdated(edit, (live[index] as NoteEntry).node));
  if (outdated.length > 0) throw new OutdatedChange(outdated.map(editUuid));
}

export async function applyEdits(
  call: WriteCall,
  edits: readonly BlockEdit[],
  applyOptions: ApplyOpts,
): Promise<Applied> {
  const { writer, notes } = call;
  const total = edits.length;
  const targetUuids = edits.map(editUuid);
  await waitWhileTyping(writer, targetUuids, applyOptions);
  await requireAsOnCard(notes, edits);
  const undoAfter = await prepareEditUndo(call, edits);
  const result = await applyEditBatch(call, edits);
  if (result !== 'written') await applyOneByOne(call, edits, { ...applyOptions, needsCheck: result === 'not-written' });

  const undo = await undoAfter();
  return {
    summary: `edited ${total} block(s): ${targetUuids.map((uuid) => `[id:${uuid}]`).join(', ')}`,
    short: `edited ${total} ${plural(total, 'block')}`,
    targetUuids,
    ...(undo ? { undo } : {}),
  };
}

async function prepareEdits(call: WriteCall): Promise<Prepared> {
  const rawEdits = readEdits(call.toolArguments.edits);
  const planner = new BlockEditPlanner(call, await call.notes.reader.properties());
  const edits = await planner.planAll(rawEdits);
  const targetUuids = edits.map(editUuid);
  return {
    approval: {
      tool: TOOL_NAME,
      title: cardTitle(edits),
      target: cardTarget(edits),
      body: { kind: 'diffs', items: edits.map(editDiff) },
      warnings: planner.warnings,
    },
    targetUuids,
    ownTargets: targetUuids,
    apply: (applyOptions) => applyEdits(call, edits, applyOptions),
  };
}

export function updateBlocksTool(approvals: ApprovalFlow): ToolDef {
  return {
    name: TOOL_NAME,
    kind: 'write',
    description:
      'Change blocks, but not the ones under them: their text, their tags, and properties such as status, priority or ' +
      `deadline. Put all edits that belong together in one call (up to ${MAX_BLOCK_EDITS}). Only existing properties can ` +
      'be set: list_properties shows their names, types and choices.',
    inputSchema: INPUT_SCHEMA,
    label: ({ edits }) =>
      Array.isArray(edits) && edits.length > 1 ? `proposing ${edits.length} edits` : 'proposing an edit',
    run: approvals.runner(TOOL_NAME, prepareEdits),
  };
}
