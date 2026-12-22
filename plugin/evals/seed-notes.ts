/**
 * Writes the example notes into the graph that is open in the test copy of Logseq, or takes them out again.
 * It only ever changes blocks whose UUID starts with EVAL_UUID_PREFIX. Running it twice changes nothing.
 *
 *   npm run evals:seed              add or update the example notes
 *   npm run evals:seed -- --remove  take them out
 */
import { parseArgs } from 'node:util';
import { isRecord } from '../../core/src/shared/guards.ts';
import { readDeepNotes } from './deep-notes.ts';
import { flattenBlocks, readEvalNotes, readLinkedNotes } from './eval-notes.ts';
import type { EvalBlock, EvalPage } from './eval-notes.ts';
import { DELETED_AT_KEY, EVAL_UUID_PREFIX, STATUS_PROPERTY, TASK_TAG } from './evals-constants.ts';
import { LogseqApp } from './logseq-app.ts';

const PAGES_WITH_EVAL_BLOCKS_QUERY = `[:find ?page-uuid :where [?block :block/uuid ?uuid] [(str ?uuid) ?text]
  [(clojure.string/starts-with? ?text "${EVAL_UUID_PREFIX}")] [?block :block/page ?page] [?page :block/uuid ?page-uuid]]`;

type LiveBlock = { uuid: string; children: LiveBlock[] };
type SeededPage = { uuid: string; isChanged: boolean };

function toLiveBlocks(value: unknown): LiveBlock[] {
  return (Array.isArray(value) ? value : [])
    .filter(isRecord)
    .map(({ uuid, children }) => ({ uuid: String(uuid), children: toLiveBlocks(children) }));
}

const isEvalBlock = ({ uuid }: LiveBlock): boolean => uuid.startsWith(EVAL_UUID_PREFIX);

/** The nesting and order of blocks as one comparable text. */
function outlineOf(blocks: readonly { uuid: string; children: readonly LiveBlock[] }[]): string {
  return blocks.map(({ uuid, children }) => `${uuid}(${outlineOf(children)})`).join();
}

async function pageUuid(app: LogseqApp, page: EvalPage): Promise<string> {
  const options = { redirect: false, createFirstBlock: false };
  const created = page.isJournal
    ? await app.call('Editor.createJournalPage', page.title)
    : await app.call('Editor.createPage', page.title, {}, options);
  if (!isRecord(created) || typeof created.uuid !== 'string') throw new Error(`Logseq made no page "${page.title}"`);

  // A name that is in the recycle bin gives back the deleted page.
  if (created[DELETED_AT_KEY] !== undefined) await app.call('Editor.restorePage', created.uuid);

  return created.uuid;
}

async function insertBlocks(app: LogseqApp, parent: string, blocks: readonly EvalBlock[]): Promise<void> {
  let previous: string | null = null;

  for (const { uuid, text, status, children } of blocks) {
    await app.call('Editor.insertBlock', previous ?? parent, text, { sibling: previous !== null, customUUID: uuid });

    if (status !== null) {
      await app.call('Editor.addBlockTag', uuid, TASK_TAG);
      await app.call('Editor.upsertBlockProperty', uuid, STATUS_PROPERTY, status);
    }

    await insertBlocks(app, uuid, children);
    previous = uuid;
  }
}

async function liveBlocks(app: LogseqApp, page: string): Promise<LiveBlock[]> {
  return toLiveBlocks(await app.call('Editor.getPageBlocksTree', page));
}

async function removeEvalBlocks(app: LogseqApp, blocks: readonly LiveBlock[]): Promise<void> {
  for (const { uuid } of blocks.filter(isEvalBlock)) await app.call('Editor.removeBlock', uuid);
}

async function seedPage(app: LogseqApp, page: EvalPage): Promise<SeededPage> {
  const uuid = await pageUuid(app, page);
  const live = await liveBlocks(app, uuid);
  const isOwn = live.every(isEvalBlock);

  if (!isOwn && !page.isJournal) {
    throw new Error(`The page "${page.title}" already has other blocks. Rename one of them.`);
  }

  if (outlineOf(live.filter(isEvalBlock)) === outlineOf(page.blocks)) return { uuid, isChanged: false };

  await removeEvalBlocks(app, live);
  for (const tag of page.tags) await app.call('Editor.addBlockTag', uuid, tag);

  await insertBlocks(app, uuid, page.blocks);
  return { uuid, isChanged: true };
}

/** Takes the example blocks off every page except the ones to keep, and deletes the pages this leaves empty. */
async function clearPages(app: LogseqApp, keep: ReadonlySet<string>): Promise<number> {
  const rows = (await app.call('DB.datascriptQuery', PAGES_WITH_EVAL_BLOCKS_QUERY)) as [string][];
  const pages = rows.map(([uuid]) => uuid).filter((uuid) => !keep.has(uuid));

  for (const page of pages) {
    await removeEvalBlocks(app, await liveBlocks(app, page));
    if ((await liveBlocks(app, page)).length === 0) await app.call('Editor.deletePage', page);
  }

  return pages.length;
}

async function seedNotes(app: LogseqApp): Promise<void> {
  const notes = await Promise.all([readEvalNotes(), readLinkedNotes(), readDeepNotes()]);
  const pages = notes.flatMap((each) => each.pages);
  const seeded: SeededPage[] = [];
  for (const page of pages) seeded.push(await seedPage(app, page));

  const written = seeded.filter(({ isChanged }) => isChanged).length;
  const removed = await clearPages(app, new Set(seeded.map(({ uuid }) => uuid)));
  const blocks = pages.flatMap((page) => flattenBlocks(page.blocks)).length;
  console.log(`${pages.length} pages with ${blocks} blocks: ${written} written, ${removed} old ones removed.`);
}

const { values } = parseArgs({ options: { remove: { type: 'boolean', default: false } } });
const app = await LogseqApp.connect();

try {
  console.log(`Graph: ${await app.evalGraph()}`);
  if (values.remove) console.log(`${await clearPages(app, new Set())} pages cleared.`);
  else await seedNotes(app);
} finally {
  app.close();
}
