import assert from 'node:assert/strict';
import { test } from 'node:test';
import { toNode } from '../src/graph/graph-entities.ts';
import type { GNode } from '../src/graph/graph-entities.ts';
import { nodePullPattern } from '../src/graph/graph-query.ts';
import { sdkResultRows } from '../src/graph/sdk-result-normalizer.ts';
import { policyLevelsFromPills } from '../src/policy/privacy-levels.ts';
import { Policy } from '../src/policy/privacy-policy.ts';

const PARENTS = 'logseq.property.class/extends';

type Entity = Record<string, unknown>;

const tag = (id: number, title: string, ...above: Entity[]): Entity => ({
  'db/id': id,
  'db/ident': `user.class/${title}-x1`,
  'block/title': title,
  ...(above.length === 0 ? {} : { [PARENTS]: above }),
});

function pageWith(fields: Entity): GNode {
  const node = toNode({ 'db/id': 1, 'block/title': 'Notes', 'block/name': 'notes', ...fields }, new Map());
  assert.ok(node);
  return node;
}

const tagged = (...tags: Entity[]): GNode => pageWith({ 'block/tags': tags });

function levelOf(page: GNode, pills: Partial<Parameters<typeof policyLevelsFromPills>[0]>): string {
  const policy = new Policy({ deny: [], allow: [] });
  policy.setLevels(policyLevelsFromPills({ local: [], cloud: [], none: [], ...pills }));
  return policy.evaluate({ node: page, chain: [] }).visibility;
}

const therapy = tag(2, 'Therapy');
const session = tag(3, 'Session', therapy);

test('a note is hidden by every tag above its tags, whatever the level or the number of parents', () => {
  const twoLevels = tagged(tag(4, 'First talk', session));
  const twoParents = tagged(tag(5, 'Meeting', tag(6, 'Work'), therapy));
  for (const page of [tagged(session), twoLevels, twoParents]) {
    assert.equal(levelOf(page, { none: ['#therapy'] }), 'hidden');
    assert.equal(levelOf(page, { local: ['#therapy'] }), 'local');
    assert.equal(levelOf(page, { none: ['/^ther/'] }), 'hidden');
    assert.equal(levelOf(page, { none: ['#garden'] }), 'cloud');
  }
});

test('a rule on the lower tag says nothing about notes of the tag above it', () => {
  assert.equal(levelOf(tagged(therapy), { none: ['#session'] }), 'cloud');
});

test("the lower tag's own page is hidden too, so its name stays unknown", () => {
  const page = pageWith({ ...session, 'block/name': 'session' });
  assert.equal(levelOf(page, { none: ['#therapy'] }), 'hidden');
  assert.equal(levelOf(page, { none: ['#garden'] }), 'cloud');
});

test('a tag above never puts a note on the Cloud list', () => {
  assert.equal(levelOf(tagged(therapy), { cloud: ['#therapy'] }), 'cloud');
  assert.equal(levelOf(tagged(session), { cloud: ['#therapy'] }), 'local');
});

test("a regex skips Logseq's own tags above, which nearly every tag has", () => {
  const root = { 'db/id': 9, 'db/ident': 'logseq.class/Root', 'block/title': 'Root Tag' };
  assert.equal(levelOf(tagged(tag(3, 'Session', root)), { none: ['/root/'] }), 'cloud');
});

test('tags in a circle end, and a tag above that has no title hides the note', () => {
  const circle = tag(2, 'Therapy', { 'db/id': 3 });
  assert.deepEqual(
    tagged(tag(3, 'Session', circle)).tags[0]?.above?.map(({ title }) => title),
    ['Therapy'],
  );
  assert.equal(levelOf(tagged(tag(3, 'Session', circle)), {}), 'cloud');
  assert.equal(levelOf(tagged(tag(3, 'Session', { 'db/id': 8 })), {}), 'hidden');
});

test('a tag that came back as a bare id once keeps the title from its other place', () => {
  const page = tagged(tag(3, 'Session', { 'db/id': 2 }, tag(4, 'Talk', therapy)));
  assert.equal(levelOf(page, {}), 'cloud');
  assert.equal(levelOf(page, { none: ['#therapy'] }), 'hidden');
});

test('the plugin API answers with other key names, and the tags above survive them', () => {
  const above = { id: 2, ident: ':user.class/Therapy-x1', title: 'Therapy' };
  const [row] = sdkResultRows([
    [
      {
        ...{ id: 1, title: 'Notes', name: 'notes' },
        tags: [{ id: 3, ident: ':user.class/Session-x1', title: 'Session', [`:${PARENTS}`]: [above] }],
      },
    ],
  ]);
  assert.equal(levelOf(pageWith(row ?? {}), { none: ['#therapy'] }), 'hidden');
});

test('every read asks for all levels, for the tags of a note and for a tag itself', () => {
  for (const recursive of [true, false]) {
    const pattern = nodePullPattern(new Map(), recursive);
    assert.ok(pattern.includes(`{:block/tags [:db/id :db/ident :block/title {:${PARENTS} ...}]}`));
    assert.equal(pattern.split(`{:${PARENTS} ...}`).length, 3);
  }
});
