import assert from 'node:assert/strict';
import { mkdir, mkdtemp, realpath, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { graphRootFrom } from '../src/graph/graph-root.ts';

async function graphIn(root: string, graphsFolder = 'graphs'): Promise<string> {
  const folder = join(root, graphsFolder, 'Demo');
  await mkdir(folder, { recursive: true });
  await writeFile(join(folder, 'db.sqlite'), '');
  return folder;
}

test('the data folder comes from the folder of the open graph, and the usual one needs no name', async () => {
  const place = await realpath(await mkdtemp(join(tmpdir(), 'graph-root-')));
  const [usual, second, linked] = ['logseq', 'second', 'linked'].map((name) => join(place, name)) as [
    string,
    string,
    string,
  ];
  const usualGraph = await graphIn(usual);
  await symlink(usual, linked);

  assert.equal(await graphRootFrom(usualGraph, usual), null);
  assert.equal(await graphRootFrom(join(linked, 'graphs', 'Demo'), usual), null, 'the same folder through a link');
  assert.equal(await graphRootFrom(await graphIn(second), usual), second);
});

test('a folder that is not a database of a data folder changes nothing, and a relative path is refused', async () => {
  const place = await mkdtemp(join(tmpdir(), 'graph-root-'));
  assert.equal(await graphRootFrom(await graphIn(place, 'other'), '/usual'), null);
  assert.equal(await graphRootFrom(join(place, 'graphs', 'Missing'), '/usual'), null);
  await assert.rejects(graphRootFrom('graphs/Demo'), /invalid graph path/);
});
