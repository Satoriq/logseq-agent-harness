import assert from 'node:assert/strict';
import { afterEach, test } from 'node:test';
import { logseqWriteEditors } from '../src/app/logseq-write-editors.ts';

const PAGE_UUID = '00000000-0000-4000-8000-0000000000a1';
const DELETED_PAGE = { uuid: PAGE_UUID, ':logseq.property/deleted-at': 1_797_880_772_210 };
const { pageEditor, metadataEditor } = logseqWriteEditors;

function useLogseqPage(page: object | null): void {
  const answer = async (): Promise<object | null> => page;
  Reflect.set(globalThis, 'logseq', { Editor: { createPage: answer, getPage: answer } });
}

afterEach(() => {
  Reflect.deleteProperty(globalThis, 'logseq');
});

test('Logseq answering with a deleted page is a failed creation, for pages and tags', async () => {
  useLogseqPage(DELETED_PAGE);
  assert.equal(await pageEditor.isInRecycleBin('Old'), true);
  await assert.rejects(pageEditor.createPage('Old'), /recycle bin/);
  await assert.rejects(metadataEditor.createTag('Old'), /recycle bin/);
});

test('a new page or tag is accepted, and no answer is a failure', async () => {
  useLogseqPage({ uuid: PAGE_UUID });
  assert.equal(await pageEditor.isInRecycleBin('New'), false);
  await pageEditor.createPage('New');
  assert.equal(await metadataEditor.createTag('New'), PAGE_UUID);

  useLogseqPage(null);
  assert.equal(await pageEditor.isInRecycleBin('New'), false);
  await assert.rejects(pageEditor.createPage('New'), /did not create/);
});
