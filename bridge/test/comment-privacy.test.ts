import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Policy } from '../../core/src/policy/privacy-policy.ts';
import { GraphReader } from '../src/graph/graph-reader/index.ts';
import { readTools } from '../src/tools/graph-read-tools.ts';
import { FakeLogseq } from './fixtures/fake-graph.ts';

/** As Logseq 2.0.4 stores them: a comment on several blocks is a child of their page and only names the blocks. */

const PAGE = 194;
const OPEN = 198;
const PRIVATE = 200;
const LOCAL_ONLY = 201;
const OTHER_OPEN = 202;
const COMMENTS_CLASS = 251;
const AREA = 900;
const COMMENT = 901;
const COMMENT_WORDS = 'She offered 5000';

const uuidOf = (id: number): string => `00000000-0000-4000-8000-${String(id).padStart(12, '0')}`;

function graphWithComment({ parent, commentedOn }: { parent: number; commentedOn: number[] }) {
  const db = new FakeLogseq();
  const place = { page: PAGE, order: 'z' };
  db.byId.set(AREA, {
    ...{ id: AREA, uuid: uuidOf(AREA), title: 'Comments', tags: [COMMENTS_CLASS] },
    ...{ ...place, parent, commentedOn },
  });
  db.byId.set(COMMENT, { id: COMMENT, uuid: uuidOf(COMMENT), title: COMMENT_WORDS, ...place, parent: AREA });
  const reader = new GraphReader({ run: db.run, graph: 'AI Sandbox' });
  const tools = readTools({ reader, policy: new Policy({ deny: [], allow: [] }), ensureGraph: async () => {} });
  const read = async (name: string, args: Record<string, unknown>, locality: 'cloud' | 'local'): Promise<string> => {
    const tool = tools.find((candidate) => candidate.name === name);
    assert.ok(tool);
    return (await tool.run(args, { locality } as never)).text;
  };
  return async (locality: 'cloud' | 'local'): Promise<string> =>
    [
      await read('get_page', { title: 'AI Test' }, locality),
      await read('get_block', { uuid: uuidOf(COMMENT) }, locality),
      await read('get_block', { uuid: uuidOf(AREA) }, locality),
      await read('search_blocks', { query: COMMENT_WORDS }, locality),
    ].join('\n');
}

test('a comment on several blocks is as private as the most private of them', async () => {
  for (const commentedOn of [
    [OPEN, PRIVATE],
    [PRIVATE, OPEN],
    [OPEN, OTHER_OPEN, LOCAL_ONLY],
  ]) {
    const readAll = graphWithComment({ parent: PAGE, commentedOn });
    assert.doesNotMatch(await readAll('cloud'), /5000/, `about ${commentedOn.join(', ')}`);
    assert.match(await readAll('local'), /5000/);
  }
});

test('a comment on open blocks, on one block or on the page stays readable', async () => {
  for (const comment of [
    { parent: PAGE, commentedOn: [OPEN, OTHER_OPEN] },
    { parent: OPEN, commentedOn: [OPEN] },
    { parent: PAGE, commentedOn: [PAGE] },
  ]) {
    assert.match(await graphWithComment(comment)('cloud'), /5000/, `about ${comment.commentedOn.join(', ')}`);
  }
});

test('a comment whose other block was deleted for good stays on this Mac', async () => {
  const readAll = graphWithComment({ parent: PAGE, commentedOn: [OPEN] });
  assert.doesNotMatch(await readAll('cloud'), /5000/);
  assert.match(await readAll('local'), /5000/);
});
