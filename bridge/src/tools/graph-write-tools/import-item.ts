import type { GNode } from '../../../../core/src/graph/graph-entities.ts';
import { countBlocks, importOutline, sectionText } from '../../../../core/src/import/import-outline.ts';
import type { ImportBlock, ImportedItem } from '../../../../core/src/import/import-types.ts';
import { plural } from '../../../../core/src/shared/text-format.ts';
import type { WriteCall } from './approval-flow.ts';
import { applyInSteps } from './batch-apply.ts';
import { changesTo, StoredItem } from './import-changes.ts';
import type { ImportChanges } from './import-changes.ts';
import { accessOptions } from './graph-tags.ts';
import { fingerprint } from './import-ledger.ts';
import type { ImportLedger } from './import-ledger.ts';
import { ensureImportPage, pageForNewItem, readImportPages } from './import-pages.ts';
import type { ImportPages } from './import-pages.ts';
import { insertOutline } from './outline-insert.ts';
import type { Applied, ApplyOpts } from './types.ts';
import { ToolInputError } from '../tool-contracts/index.ts';

/** About what the CLI takes in one step in a few seconds. */
const MAX_STEP_CHARACTERS = 50_000;
const HIDDEN_PART = (title: string): string =>
  `"${title}" is in this project already, and a part of it is hidden from AI. Importing it again would show that part, so nothing was changed.`;
const STOPPED = 'The import stopped, so what it had added was removed again: ';

/** What importing an item would do. Nothing is written yet. */
export type ImportPlan = {
  item: ImportedItem;
  pages: ImportPages;
  pageTitle: string;
  /** The same item from an earlier import. */
  stored: StoredItem | null;
  changes: ImportChanges;
};

/** `isByUser`: picked in the panel, where only the user's own marks decide who reads it. */
export type ImportWrite = { ledger: ImportLedger; options: ApplyOpts; isByUser: boolean };

/** The numbers for the user, before and after. */
export function planSummary({ stored, changes }: ImportPlan): { added: number; removed: number; isSame: boolean } {
  const added = countBlocks(changes.additions.flatMap(({ sections }) => sections));
  const removed = changes.removals.length;
  return { added, removed, isSame: stored !== null && added === 0 && removed === 0 };
}

/**
 * The same item from an earlier import. To a cloud model a hidden one is not there. For a file of the user
 * that would write the hidden words again in the open, so then nothing is imported.
 */
async function storedItem(
  { notes, toolContext: { locality } }: WriteCall,
  pages: readonly GNode[],
  title: string,
): Promise<StoredItem | null> {
  const canSee = (node: GNode, chain: GNode[]): boolean => notes.canSee(node, chain);

  for (const page of pages) {
    const blocks = await notes.reader.pageBlocks(page.id);
    const same = blocks
      .filter((node) => node.parentId === page.id && node.title.trim() === title && node.uuid !== null)
      .map((block) => new StoredItem(block, page, { blocks, canSee }));
    if (locality === 'local' && same.some((item) => !item.isReadable)) throw new ToolInputError(HIDDEN_PART(title));

    const stored = same.find(({ block }) => canSee(block, [page]));
    if (stored) return stored;
  }

  return null;
}

export async function planImport(call: WriteCall, item: ImportedItem, ledger: ImportLedger): Promise<ImportPlan> {
  const pages = await readImportPages(call, item.kind);
  const stored = await storedItem(call, pages.pages, item.title);

  if (stored) {
    const changes = changesTo(stored, item, await ledger.parts(stored.uuid));
    return { item, pages, stored, changes, pageTitle: stored.page.title };
  }

  const pageTitle = await pageForNewItem(call, pages, countBlocks(item.sections));
  const changes = { additions: [{ after: null, sections: item.sections }], removals: [] };
  return { item, pages, stored, changes, pageTitle };
}

/** Whole sections, a few at a time, so that a long meeting can be stopped and shows how far it is. */
function inSteps(sections: readonly ImportBlock[]): ImportBlock[][] {
  const steps: ImportBlock[][] = [];
  let characters = 0;

  for (const section of sections) {
    const { length } = sectionText(section);
    const isFull = characters + length > MAX_STEP_CHARACTERS;
    if (steps.length === 0 || isFull) steps.push([]);

    characters = isFull ? length : characters + length;
    steps.at(-1)?.push(section);
  }

  return steps;
}

async function addItem(call: WriteCall, plan: ImportPlan, { options, isByUser }: ImportWrite): Promise<string> {
  const { writer } = call;
  const { item, pages, pageTitle } = plan;
  await ensureImportPage(call, pages, pageTitle);
  const place = {
    ...{ 'target-page': pageTitle, pos: 'last-child' },
    ...(isByUser ? {} : await accessOptions(call)),
  };
  const [uuid] = await writer.resultUuids(await writer.apply(['upsert', 'block'], { ...place, content: item.title }));
  if (!uuid) throw new Error('the page could not be written');

  const target = { 'target-uuid': uuid.toLowerCase(), pos: 'last-child' };
  const facts = item.facts.map((text) => ({ text, children: [] }));

  try {
    await applyInSteps(inSteps([...facts, ...item.sections]), options, async (sections) => {
      await insertOutline(call, importOutline(sections), target);
    });
  } catch (error) {
    await writer.run(['remove', 'block'], { uuid });
    throw new Error(`${STOPPED}${(error as Error).message}`, { cause: error });
  }

  return uuid;
}

/** From the end, so that a block that something goes after is still there. */
async function updateItem(
  call: WriteCall,
  { stored, changes }: ImportPlan & { stored: StoredItem },
  { isByUser }: ImportWrite,
): Promise<string> {
  const access = isByUser ? {} : await accessOptions(call);

  for (const { after, sections } of changes.additions.toReversed()) {
    const previous = after ?? stored.lastFact?.uuid?.toLowerCase();
    const target = previous
      ? { 'target-uuid': previous, pos: 'sibling' }
      : { 'target-uuid': stored.uuid, pos: 'first-child' };
    await insertOutline(call, importOutline(sections), { ...target, ...access });
  }

  for (const uuid of changes.removals) await call.writer.apply(['remove', 'block'], { uuid });

  return stored.uuid;
}

/** Remembers which blocks are the file's own, by comparing them with it. What the user added isn't. */
async function remember(
  { notes: { reader } }: WriteCall,
  { plan, uuid, ledger }: { plan: ImportPlan; uuid: string; ledger: ImportLedger },
): Promise<void> {
  const page = await reader.pageByTitle(plan.pageTitle);
  const blocks = page ? await reader.pageBlocks(page.id) : [];
  const block = blocks.find((node) => node.uuid?.toLowerCase() === uuid.toLowerCase());
  if (!page || !block) return;

  const ours = new Set(plan.item.sections.map((section) => fingerprint(sectionText(section))));
  const parts = new StoredItem(block, page, { blocks, canSee: () => true }).parts.filter((part) =>
    ours.has(part.fingerprint),
  );
  await ledger.save(uuid, parts);
}

export async function applyImport(call: WriteCall, plan: ImportPlan, write: ImportWrite): Promise<Applied> {
  const { stored, item } = plan;
  const { added, removed } = planSummary(plan);
  const uuid = stored ? await updateItem(call, { ...plan, stored }, write) : await addItem(call, plan, write);
  await remember(call, { plan, uuid, ledger: write.ledger });
  const replaced = removed > 0 ? `, removed ${removed}` : '';
  return {
    // Without the page's name: it holds the project's, which this model may not have got.
    summary: `imported "${item.title}" [id:${uuid}]: added ${added} ${plural(added, 'block')}${replaced}`,
    short: `added ${added} ${plural(added, 'block')}${replaced}`,
    targetUuids: [uuid],
    created: stored ? [] : [uuid],
  };
}
