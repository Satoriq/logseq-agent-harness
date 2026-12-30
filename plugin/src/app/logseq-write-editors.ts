import { RECYCLED_AT_PROPERTY } from '../../../core/src/graph/graph-entities.ts';
import { inRecycleBinMessage } from '../engine/reviewed-page-write/reviewed-page-write-constants.ts';
import type { PluginEngineNativeReadOnlyRuntimeOptions } from '../engine/native-read-only-runtime/index.ts';
import { logseqEditor } from './logseq-editor-port.ts';

type WriteEditors = Required<Omit<NonNullable<PluginEngineNativeReadOnlyRuntimeOptions['appendWrite']>, 'approvals'>>;

type CreatePageOptions = NonNullable<Parameters<typeof logseq.Editor.createPage>[2]> & { class?: boolean };

/** Logseq (2.0.4) finds deleted pages by name too, with this mark on them. */
function isDeletedPage(page: object | null): boolean {
  return page !== null && Boolean(Reflect.get(page, `:${RECYCLED_AT_PROPERTY}`));
}

/** For a name in the recycle bin, Logseq makes nothing and answers with the deleted page. */
export async function createNewPage(title: string, options: CreatePageOptions = {}): Promise<string> {
  const page = await logseq.Editor.createPage(title, {}, { redirect: false, ...options });
  if (!page?.uuid) throw new Error(`Logseq did not create "${title}".`);
  if (isDeletedPage(page)) throw new Error(inRecycleBinMessage(title));

  return page.uuid;
}

async function updateBlock(uuid: string, content: string): Promise<void> {
  await logseq.Editor.updateBlock(uuid, content);
}

/** Logseq's own write calls, as the reviewed write tools use them after a card was accepted. */
export const logseqWriteEditors: WriteEditors = {
  editor: {
    async insertBatchBlock(parent, batch, options) {
      const inserted = await logseq.Editor.insertBatchBlock(
        parent,
        batch as unknown as Parameters<typeof logseq.Editor.insertBatchBlock>[1],
        options,
      );
      return inserted?.map((block) => ({ uuid: block.uuid })) ?? null;
    },
    updateBlock,
  },
  updateEditor: { updateBlock },
  pageEditor: {
    async createPage(title) {
      await createNewPage(title);
    },
    async isInRecycleBin(title) {
      return isDeletedPage(await logseq.Editor.getPage(title));
    },
    async deletePage(title) {
      await logseq.Editor.deletePage(title);
    },
    renamePage: logseqEditor.renamePage,
  },
  blockEditor: {
    async removeBlock(uuid) {
      await logseq.Editor.removeBlock(uuid);
    },
    async moveBlock(sourceUuid, targetUuid, options) {
      await logseq.Editor.moveBlock(sourceUuid, targetUuid, options);
    },
  },
  metadataEditor: {
    async upsertBlockProperty(uuid, property, value) {
      await logseq.Editor.upsertBlockProperty(uuid, property, value, { reset: true });
    },
    async removeBlockProperty(uuid, property) {
      await logseq.Editor.removeBlockProperty(uuid, property);
    },
    async addBlockTag(uuid, tagUuid) {
      await logseq.Editor.addBlockTag(uuid, tagUuid);
    },
    async removeBlockTag(uuid, tagUuid) {
      await logseq.Editor.removeBlockTag(uuid, tagUuid);
    },
    // class: true makes a real user tag (user.class/…); createTag would make a plugin-owned one.
    createTag: (title) => createNewPage(title, { class: true }),
  },
};
