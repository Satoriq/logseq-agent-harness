import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { GNode } from '../../core/src/graph/graph-entities.ts';
import { Policy } from '../../core/src/policy/privacy-policy.ts';
import { parseRules } from '../../core/src/policy/privacy-rules.ts';
import {
  GEMMA_NOTES_PROFILE,
  GEMMA_PICTURES_PROFILE,
  NativeRag,
  NoteSearch,
  pictureContent,
} from '../src/engine/native-rag.ts';
import type { NativeRagOptions } from '../src/engine/native-rag.ts';
import type { SdkGraphPort } from '../src/engine/sdk-graph/index.ts';
import type { FileStorageLike } from '../src/engine/storage/index.ts';

const uuid = (id: number) => `00000000-0000-4000-8000-${String(id).padStart(12, '0')}`;
const file = (id: number) => `assets/${uuid(id)}.png`;

function node(fields: Partial<GNode> & { id: number }): GNode {
  return {
    uuid: uuid(fields.id),
    title: '',
    name: null,
    ident: null,
    pageId: null,
    parentId: null,
    order: String(fields.id),
    journalDay: null,
    status: null,
    tags: [],
    refs: [],
    props: new Map(),
    properties: [],
    createdAt: null,
    updatedAt: null,
    createdFromProperty: null,
    parent: null,
    ...fields,
  };
}

/** Page 1 holds notes and pictures; page 2 is hidden from every model. */
function sampleBlocks(): GNode[] {
  const page = node({ id: 1, title: 'Trip', name: 'trip' });
  const secret = node({ id: 2, title: 'Secret', name: 'secret' });
  const block = (id: number, title: string, fields: Partial<GNode> = {}): GNode =>
    node({ id, title, pageId: 1, parentId: 1, parent: page, ...fields });
  return [
    page,
    secret,
    block(10, 'We stayed near the beach.'),
    block(11, 'IMG_1', { assetType: 'png' }),
    block(12, 'IMG_2', { assetType: 'png' }),
    block(13, 'IMG_3', { assetType: 'png', tags: [{ id: 98, title: 'private', ident: null }] }),
    block(14, 'Salary slip', { assetType: 'png' }),
    block(15, 'Tickets', { assetType: 'pdf' }),
    block(20, 'IMG_4', { assetType: 'png', pageId: 2, parentId: 2, parent: secret }),
  ];
}

function graphOf(blocks: GNode[]): SdkGraphPort {
  const pages = () => blocks.filter((block) => block.name !== null).map((block) => block.id);
  return {
    indexPageIdsComplete: async () => pages(),
    indexChangedPageIds: async () => pages(),
    pageIdsWithAssets: async (types: readonly string[]) => [
      ...new Set(blocks.filter((block) => types.includes(block.assetType ?? '')).map((block) => block.pageId!)),
    ],
    pageBlocksWithChainsComplete: async (pageId: number) => blocks.filter((block) => block.pageId === pageId),
    byIds: async (ids: readonly number[]) => blocks.filter((block) => ids.includes(block.id)),
    byUuids: async (uuids: readonly string[]) => blocks.filter((block) => uuids.includes(block.uuid ?? '')),
    blocksWithWords: async () => new Map(),
    childIds: async (ids: readonly number[]) =>
      blocks.filter((block) => ids.includes(block.parentId ?? -1)).map((block) => block.id),
  } as unknown as SdkGraphPort;
}

function memoryStorage(): FileStorageLike & { values: Map<string, string> } {
  const values = new Map<string, string>();
  return {
    values,
    getItem: async (key) => values.get(key),
    setItem: async (key, value) => void values.set(key, value),
    removeItem: async (key) => void values.delete(key),
    hasItem: async (key) => values.has(key),
    allKeys: async () => [...values.keys()],
  };
}

const locks = {
  locks: {
    request: async <T>(_name: string, _options: { mode: 'exclusive' }, operation: () => Promise<T>) => operation(),
  },
};

/** Beach questions match the beach note and pictures 11 and 13; other pictures show something else. */
const BEACH = [1, 0];
const OTHER = [0, 1];
const embedText = (text: string): number[] => (text.includes('beach') ? BEACH : OTHER);

function setup(blocks = sampleBlocks(), storage = memoryStorage()) {
  const embeddedPictures: string[] = [];
  const shared: Omit<NativeRagOptions, 'embed'> = {
    graphName: 'DB graph',
    graph: graphOf(blocks),
    policy: new Policy({ deny: parseRules(['page:Secret']), allow: [] }),
    storage,
    ensureGraph: async () => undefined,
    policyUpdatedAt: 1,
    bannedWords: async () => ['salary'],
    locks,
  };
  const embed = async (texts: readonly string[]) => texts.map(embedText);
  const notes = new NativeRag({ ...shared, embed });
  const pictures = new NativeRag({
    ...shared,
    profile: GEMMA_PICTURES_PROFILE,
    content: pictureContent(shared.graph),
    embed,
    embedDocuments: async (paths) => {
      embeddedPictures.push(...paths);
      // Picture 12 is damaged: an empty vector.
      return paths.map((path) => (path === file(12) ? [] : path === file(20) || path === file(14) ? OTHER : BEACH));
    },
  });
  return { search: new NoteSearch({ notes, pictures }), notes, pictures, embeddedPictures, storage, blocks };
}

test('only pictures a local model may see are opened, and only image files', async () => {
  const { search, embeddedPictures } = setup();
  await search.rebuild();
  assert.deepEqual(embeddedPictures, [file(11), file(12), file(13)]);
});

test('a damaged picture is left out and the others on its page are still found', async () => {
  const { search, pictures } = setup();
  await search.rebuild();
  const found = await pictures.search('beach');
  assert.deepEqual(found.map((result) => result.uuid).sort(), [uuid(11), uuid(13)]);
});

test('a cloud model never gets a #private picture, and gets references only', async () => {
  const { search } = setup();
  await search.rebuild();
  const cloud = await search.searchRefs('beach', { locality: 'cloud', purpose: 'automatic' });
  assert.deepEqual(cloud, [
    { uuid: uuid(10), ordinal: 0 },
    { uuid: uuid(11), ordinal: 0 },
  ]);
});

test('a picture hidden after the build is not returned', async () => {
  const { search, blocks } = setup();
  await search.rebuild();
  blocks.find((block) => block.id === 11)!.title = 'Salary beach';
  const found = await search.search('beach');
  assert.ok(found.every((result) => result.uuid !== uuid(11)));
});

test('the model is told which result is a picture, without the file path', async () => {
  const { search } = setup();
  await search.rebuild();
  const { text, passages } = await search.context('beach');
  assert.match(passages[1]?.label ?? '', /^Picture: Trip/);
  assert.match(text, /This block is a picture/);
  assert.doesNotMatch(text, /assets\//);
});

test('an unrelated question gets no pictures', async () => {
  const { search } = setup();
  await search.rebuild();
  const found = await search.search('quarterly report');
  assert.ok(found.every((result) => !result.label.startsWith('Picture: ')));
});

test('editing the notes around a picture does not embed it again; a new picture is embedded alone', async () => {
  const first = setup();
  await first.search.rebuild();
  first.blocks.find((block) => block.id === 11)!.title = 'Renamed';
  const again = setup(first.blocks, first.storage);
  await again.pictures.rebuild();
  assert.deepEqual(again.embeddedPictures, [file(12)], 'only the damaged one is tried again');
});

test('each mode keeps its own index: building one never deletes another', async () => {
  const { search, storage, notes } = setup();
  await search.rebuild();
  const pictureKeys = [...storage.values.keys()].filter((key) => key.includes(GEMMA_PICTURES_PROFILE.storagePrefix));
  assert.ok(pictureKeys.length > 0);
  await notes.reset();
  assert.ok(pictureKeys.every((key) => storage.values.has(key)));
  assert.equal(await notes.hasIndex(), false);
  assert.notEqual(GEMMA_NOTES_PROFILE.storagePrefix, GEMMA_PICTURES_PROFILE.storagePrefix);
});

test('the saved picture index holds no file path and no note text', async () => {
  const { pictures, storage } = setup();
  await pictures.rebuild();
  assert.ok([...storage.values.values()].every((value) => !/assets\/|IMG_|Trip/u.test(value)));
});

test('when the picture search fails, the question still gets its notes', async () => {
  const { notes } = setup();
  await notes.rebuild();
  const errors: unknown[] = [];
  const pictures = { search: async () => Promise.reject(new Error('GPU lost')) } as unknown as NativeRag;
  const search = new NoteSearch({ notes, pictures, onPictureError: (error) => errors.push(error) });
  assert.deepEqual(
    (await search.search('beach')).map((result) => result.uuid),
    [uuid(10)],
  );
  assert.equal(errors.length, 1);
});

/** Six notes and 25 pictures that all match "beach". */
function manyPictures(maxPictures?: () => number): NoteSearch {
  const page = node({ id: 1, title: 'Trip', name: 'trip' });
  const block = (id: number, title: string, fields: Partial<GNode> = {}): GNode =>
    node({ id, title, pageId: 1, parentId: 1, parent: page, ...fields });
  const notes = Array.from({ length: 6 }, (_, index) => block(30 + index, `beach note ${index}`));
  const pictures = Array.from({ length: 25 }, (_, index) => block(50 + index, `IMG_${index}`, { assetType: 'png' }));
  const indexes = setup([page, ...notes, ...pictures]);
  return new NoteSearch({ notes: indexes.notes, pictures: indexes.pictures, ...(maxPictures ? { maxPictures } : {}) });
}

test('a search adds at most the number of pictures that the user set, 10 by default', async () => {
  let limit = 1000;
  const countPictures = async (search: NoteSearch) =>
    (await search.search('beach')).filter(({ label }) => label.startsWith('Picture: ')).length;

  const byDefault = manyPictures();
  await byDefault.rebuild();
  assert.equal(await countPictures(byDefault), 10);

  const search = manyPictures(() => limit);
  await search.rebuild();
  assert.equal(await countPictures(search), 25, 'every picture that matches well enough');
  limit = 3;
  assert.equal(await countPictures(search), 3, 'a changed setting counts at the next search');
  limit = 0;
  assert.equal(await countPictures(search), 0);
});

test('only two pictures come before the weaker notes; the others follow all notes', async () => {
  const search = manyPictures(() => 5);
  await search.rebuild();
  const kinds = (await search.search('beach')).map(({ label }) => (label.startsWith('Picture: ') ? 'P' : 'n'));
  assert.equal(kinds.join(''), 'nnPPnnnnPPP');
});
