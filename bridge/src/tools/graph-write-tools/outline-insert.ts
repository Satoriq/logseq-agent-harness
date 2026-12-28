import { randomUUID } from 'node:crypto';
import { unlink, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { omitUndefined } from '../../../../core/src/shared/objects.ts';
import { plural } from '../../../../core/src/shared/text-format.ts';
import { isUuid } from '../../graph/graph-reader/index.ts';
import { cliMessage } from '../cli-result-utils.ts';
import { tagsEdn } from '../graph-write-text.ts';
import { ToolInputError } from '../tool-contracts/index.ts';
import type { WriteCall } from './approval-flow.ts';
import { additionUndo } from './change-undo.ts';
import { accessOptions, targetWithAccess } from './graph-tags.ts';
import type { GraphWriter } from './graph-writer.ts';
import type { InsertPlace, InsertPosition } from './insert-place.ts';
import type { Applied, Prepared } from './types.ts';

/** Text that is ready to go in as blocks, and its place. */
export type OutlineInsert = {
  toolName: string;
  title: string;
  place: InsertPlace;
  position: InsertPosition;
  /** From `normalizeOutline`. */
  markdown: string;
  blocks: number;
  warnings: readonly string[];
  /** The text to write instead when no one has read the card. It may not add links or tags. */
  unreviewedMarkdown?: string;
  /** The text goes into every later chat of a project, so what a local model wrote is kept from cloud models. */
  keepsLocal?: boolean;
};

type InsertPlan = Pick<OutlineInsert, 'place' | 'blocks'> & { options: Record<string, string> };

/**
 * The turn prefix lets chat deletion remove a file left behind by a crash, without touching
 * another chat's pending write. A non-chat caller gets an isolated generated prefix.
 */
function blocksFilePath({ writer, toolContext }: WriteCall): string {
  const { turnId } = toolContext;
  const turnIdentifier = turnId && isUuid(turnId) ? turnId.toLowerCase() : randomUUID();
  return join(writer.dependencies.runDir, `blocks-${turnIdentifier}-${randomUUID()}.md`);
}

/** Asks Logseq for a dry run; returns warnings about pages the change would create. */
async function previewInsert(writer: GraphWriter, options: InsertPlan['options']): Promise<string[]> {
  const previewResult = await writer.run(['upsert', 'block'], { ...options, 'dry-run': true });
  if (!previewResult.ok) throw new ToolInputError(`Logseq rejected the preview: ${cliMessage(previewResult)}`);

  const newPageTitles = (previewResult.json as { data?: Record<string, unknown> } | null)?.data?.['would-create-pages'];
  if (!Array.isArray(newPageTitles) || newPageTitles.length === 0) return [];

  return [`Will create new page(s): ${newPageTitles.map(String).join(', ')}`];
}

async function applyInsert(call: WriteCall, { place, options, blocks }: InsertPlan): Promise<Applied> {
  const { writer } = call;
  const target = (await place.finalOptions?.(writer)) ?? place.options;
  const uuids = await writer.resultUuids(await writer.apply(['upsert', 'block'], { ...options, ...target }));
  const blockIds = uuids.length ? `: ${uuids.map((uuid) => `[id:${uuid}]`).join(', ')}` : '';
  return {
    summary: `added ${blocks} block(s)${blockIds}`,
    short: `added ${blocks} ${plural(blocks, 'block')}`,
    targetUuids: [...place.targetUuids, ...uuids],
    created: uuids,
    ...omitUndefined({ undo: await additionUndo(call, uuids) }),
  };
}

/** Writes an outline that was checked before, and gives the ids of the new blocks. */
export async function insertOutline(
  call: WriteCall,
  markdown: string,
  options: Record<string, string>,
): Promise<string[]> {
  const { writer } = call;
  const blocksFile = blocksFilePath(call);
  await writeFile(blocksFile, `${markdown}\n`, { mode: 0o600 });

  try {
    return await writer.resultUuids(await writer.apply(['upsert', 'block'], { ...options, 'blocks-file': blocksFile }));
  } finally {
    await unlink(blocksFile).catch(() => undefined);
  }
}

/** Checks the insert with a dry run and builds its card. The text waits in a private file until then. */
export async function prepareOutlineInsert(call: WriteCall, insert: OutlineInsert): Promise<Prepared> {
  const { toolName, title, place, position, markdown, blocks, warnings, unreviewedMarkdown, keepsLocal } = insert;
  const { writer } = call;
  const blocksFile = blocksFilePath(call);
  const save = (text: string): Promise<void> => writeFile(blocksFile, `${text}\n`, { mode: 0o600 });
  const cleanup = (): Promise<void> => unlink(blocksFile).catch(() => undefined);
  await save(markdown);

  const options = {
    pos: position === 'after' ? 'sibling' : position,
    ...(place.aiTagTitle ? { 'update-tags': tagsEdn([place.aiTagTitle]) } : {}),
    'blocks-file': blocksFile,
  };

  try {
    const previewWarnings = await previewInsert(writer, { ...options, ...place.options });
    return {
      approval: {
        tool: toolName,
        title,
        target: keepsLocal ? targetWithAccess(call, place.target) : place.target,
        body: { kind: 'blocks', text: markdown },
        warnings: [...warnings, ...previewWarnings],
      },
      targetUuids: place.targetUuids,
      isKeptLocal: keepsLocal === true,
      cleanup,
      apply: async ({ isUnreviewed }) => {
        if (isUnreviewed && unreviewedMarkdown !== undefined) await save(unreviewedMarkdown);

        const access = keepsLocal ? await accessOptions(call) : {};
        return applyInsert(call, { place, options: { ...options, ...access }, blocks });
      },
    };
  } catch (error) {
    await cleanup();
    throw error;
  }
}
