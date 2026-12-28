import { objectInput } from '../../../../core/src/tools/input-schema.ts';
import { ToolInputError } from '../tool-contracts/index.ts';
import type { ToolDef } from '../tool-contracts/index.ts';
import type { ApprovalFlow, WriteCall } from './approval-flow.ts';
import { applyInSteps } from './batch-apply.ts';
import {
  MAX_PAGE_UPDATES,
  MAX_PROPERTY_EDITS,
  MAX_TAG_EDITS,
  WRITE_CARD_TITLE,
} from './graph-write-tools-constants.ts';
import { applyPageUpdate, pageUpdateDiff, planPageUpdate, type PageUpdate } from './page-update.ts';
import type { Applied, ApplyOpts, Prepared } from './types.ts';
import { WRITE_ARG } from './write-args.ts';

const TOOL_NAME = 'update_page';

const UPDATE_FIELDS = {
  add_tags: { ...WRITE_ARG.addTags, maxItems: MAX_TAG_EDITS },
  remove_tags: { ...WRITE_ARG.removeTags, maxItems: MAX_TAG_EDITS },
  set_properties: { type: 'object', description: 'Names of existing properties with their new values' },
  remove_properties: { ...WRITE_ARG.removeProperties, maxItems: MAX_PROPERTY_EDITS },
};

const INPUT_SCHEMA: ToolDef['inputSchema'] = objectInput({
  page: WRITE_ARG.page,
  ...UPDATE_FIELDS,
  pages: {
    type: 'array',
    minItems: 1,
    maxItems: MAX_PAGE_UPDATES,
    description: 'Instead of "page": several pages, each with its own changes',
    items: objectInput({ page: WRITE_ARG.page, ...UPDATE_FIELDS }, ['page']),
  },
});

function readUpdates(toolArguments: Record<string, unknown>): Record<string, unknown>[] {
  const { page, pages } = toolArguments;
  if (pages === undefined) return [toolArguments];
  if (page !== undefined) throw new ToolInputError('give "page" or "pages", not both');

  if (!Array.isArray(pages) || pages.length === 0 || pages.length > MAX_PAGE_UPDATES) {
    throw new ToolInputError(`"pages" must be a list of 1 to ${MAX_PAGE_UPDATES} page updates`);
  }

  return (pages as unknown[]).map((update) => {
    if (update === null || typeof update !== 'object' || Array.isArray(update)) {
      throw new ToolInputError('each entry in "pages" must be an object with "page"');
    }

    return update as Record<string, unknown>;
  });
}

async function planUpdates(call: WriteCall): Promise<PageUpdate[]> {
  const properties = await call.notes.reader.properties();
  const updates: PageUpdate[] = [];

  for (const updateArguments of readUpdates(call.toolArguments)) {
    const update = await planPageUpdate(call, properties, updateArguments);

    if (updates.some((earlier) => earlier.page.id === update.page.id)) {
      throw new ToolInputError(`page "${update.page.title}" is updated twice`);
    }

    updates.push(update);
  }

  return updates;
}

function targetUuidsOf(updates: readonly PageUpdate[]): string[] {
  return updates.flatMap(({ page }) => (page.uuid ? [page.uuid.toLowerCase()] : []));
}

async function applyUpdates(
  { writer, notes }: WriteCall,
  updates: readonly PageUpdate[],
  applyOptions: ApplyOpts,
): Promise<Applied> {
  const total = updates.length;

  await applyInSteps(updates, applyOptions, async (update, doneCount) => {
    try {
      await applyPageUpdate(writer, notes, update);
    } catch (error) {
      if (total === 1) throw error;

      throw new Error(
        `${doneCount} of ${total} pages updated, then "${update.page.title}": ${(error as Error).message}`,
        { cause: error },
      );
    }
  });

  const titles = updates.map(({ page }) => `"${page.title}"`).join(', ');
  return {
    summary: total === 1 ? `updated page ${titles}` : `updated ${total} pages: ${titles}`,
    short: total === 1 ? `updated ${titles}` : `updated ${total} pages`,
    targetUuids: targetUuidsOf(updates),
  };
}

async function prepareUpdates(call: WriteCall): Promise<Prepared> {
  const updates = await planUpdates(call);
  const only = updates.length === 1 ? updates[0] : undefined;
  return {
    approval: {
      tool: TOOL_NAME,
      title: only ? WRITE_CARD_TITLE.updatePage : WRITE_CARD_TITLE.updatePages(updates.length),
      target: only ? `page "${only.page.title}"` : `${updates.length} pages`,
      body: only ? { kind: 'diff', ...pageUpdateDiff(only) } : { kind: 'diffs', items: updates.map(pageUpdateDiff) },
      warnings: [...new Set(updates.flatMap((update) => update.warnings))],
    },
    asksInChats: true,
    targetUuids: targetUuidsOf(updates),
    apply: (applyOptions) => applyUpdates(call, updates, applyOptions),
  };
}

export function updatePageTool(approvals: ApprovalFlow): ToolDef {
  return {
    name: TOOL_NAME,
    kind: 'write',
    description:
      `Change the tags or properties of a page itself, or of up to ${MAX_PAGE_UPDATES} pages with "pages", such as #Book on ` +
      'every book page. Its text is in blocks: update_blocks changes those. A privacy tag can be added but not removed, ' +
      'and ai-access can only be set to local-only or none.',
    inputSchema: INPUT_SCHEMA,
    label: () => 'proposing page metadata changes',
    run: approvals.runner(TOOL_NAME, prepareUpdates),
  };
}
