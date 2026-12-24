import assert from 'node:assert/strict';
import { test } from 'node:test';
import { chainOf } from '../../core/src/graph/graph-entities.ts';
import { SdkGraphPort } from '../../core/src/graph/sdk-graph-port.ts';
import { Policy } from '../../core/src/policy/privacy-policy.ts';

const uuidOf = (id: number): string => `00000000-0000-4000-8000-${String(id).padStart(12, '0')}`;
const PAGE = { 'db/id': 1, 'block/uuid': uuidOf(1), 'block/title': 'Garden', 'block/name': 'garden' };
const PRIVATE = [{ 'db/id': 90, 'block/title': 'private' }];

function block(id: number, title: string, parent: Record<string, unknown>, more = {}): Record<string, unknown> {
  return {
    ...{ 'db/id': id, 'block/uuid': uuidOf(id), 'block/title': title, 'block/order': `a${id}` },
    ...{ 'block/page': { 'db/id': 1 }, 'block/parent': parent, ...more },
  };
}

function sdkFor(all: readonly Record<string, unknown>[]) {
  return {
    datascriptQuery: async (query: string, ...inputs: unknown[]): Promise<never> => {
      if (query.includes('logseq.property/type _')) return [] as never;
      if (query.includes('(count ')) return [[query.includes('original-name') ? 0 : 9]] as never;
      if (query.includes('(max ')) return [[7]] as never;
      if (!query.includes('(pull ')) return all.map((entity) => [entity['db/id']]) as never;

      const ids = Array.isArray(inputs[0]) ? inputs[0] : [];
      return all
        .filter((entity) => ids.includes(entity['db/id']) || query.includes(String(entity['block/uuid'])))
        .map((entity) => [entity]) as never;
    },
  };
}

test('the browser-local reader knows where a finding is from', async () => {
  const heading = block(2, 'Investigations', PAGE);
  const question = block(3, 'Is it acid?', heading);
  const group = block(4, 'Findings', question);
  const finding = block(5, 'The soil is acid', group);
  const quote = block(6, `“It is acid” [[${uuidOf(7)}]]`, finding);
  const source = block(7, 'It is acid', PAGE, { 'block/tags': PRIVATE });
  const all = [heading, question, group, finding, quote, source];
  const graph = new SdkGraphPort({ db: sdkFor(all), graph: 'AI Sandbox' });
  const [node] = await graph.byIds([5]);
  assert.ok(node);
  assert.deepEqual(
    node.sources?.map((entry) => entry?.title),
    ['It is acid'],
  );
  const policy = new Policy({ deny: [], allow: [] });
  assert.equal(policy.evaluate({ node, chain: chainOf(node) }).visibility, 'local');
  policy.setLevels({ local: [], cloud: [], none: [{ kind: 'tag', tag: 'private', source: '#private' }] });
  assert.equal(policy.evaluate({ node, chain: chainOf(node) }).visibility, 'hidden');
});

test('the browser-local reader gives a comment on several blocks the strictest of their rules', async () => {
  const open = block(2, 'Order seeds', PAGE);
  const secret = block(3, 'Salary talk', PAGE, { 'block/tags': PRIVATE });
  const commentOn = (blocks: readonly Record<string, unknown>[]): Record<string, unknown>[] => {
    const area = block(4, 'Comments', PAGE, { 'logseq.property.comments/blocks': blocks });
    return [open, secret, area, block(5, 'She offered 5000', area)];
  };
  const visibilityOf = async (all: readonly Record<string, unknown>[]): Promise<string> => {
    const [node] = await new SdkGraphPort({ db: sdkFor(all), graph: 'AI Sandbox' }).byIds([5]);
    assert.ok(node);
    return new Policy({ deny: [], allow: [] }).evaluate({ node, chain: chainOf(node) }).visibility;
  };
  assert.equal(await visibilityOf(commentOn([open, secret])), 'local');
  assert.equal(await visibilityOf(commentOn([open, block(6, 'Water', PAGE)])), 'local', 'one of them is unknown');
  assert.equal(await visibilityOf([...commentOn([open, block(6, 'Water', PAGE)]), block(6, 'Water', PAGE)]), 'cloud');
});
