import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { GNode, PropertyInfo } from '../../core/src/graph/graph-entities.ts';
import type { Visibility } from '../../core/src/policy/privacy-policy.ts';
import { writeLocalReply } from '../src/app/local-reply.ts';

const SOURCE = '00000000-0000-4000-8000-000000000001';
const REPLY = '00000000-0000-4000-8000-000000000002';

function harness(visibility: Visibility) {
  const calls: string[] = [];
  const access = { title: 'ai-access', ident: 'user.property/ai-access-abc' } as PropertyInfo;
  const reply = { uuid: REPLY, title: 'AI:', parent: null } as GNode;
  return {
    calls,
    dependencies: {
      editor: {
        insertChild: async (parent: string, text: string) => (calls.push(`insert ${parent} ${text}`), REPLY),
        setProperty: async (_uuid: string, property: string, value: string) =>
          void calls.push(`mark ${property} ${value}`),
        updateText: async (_uuid: string, text: string) => void calls.push(`text ${text}`),
        remove: async () => void calls.push('remove'),
      },
      graph: {
        properties: async () => new Map([[access.ident, access]]),
        dropPropertyCache: () => undefined,
        byUuids: async () => [reply],
      },
      policy: { evaluate: () => ({ visibility, reason: 'test' }) },
    },
  };
}

test('a browser-local @ai answer is marked local-only before its text is written', async () => {
  const { dependencies, calls } = harness('local');
  await writeLocalReply(dependencies, SOURCE, 'the answer');
  assert.deepEqual(calls, [
    `insert ${SOURCE} AI:`,
    'mark user.property/ai-access-abc local-only',
    'text AI: the answer',
  ]);
});

test('when the mark does not hide the block, the answer is not written at all', async () => {
  const { dependencies, calls } = harness('cloud');
  await assert.rejects(writeLocalReply(dependencies, SOURCE, 'the answer'), /could not be marked/);
  assert.equal(calls.at(-1), 'remove');
  assert.equal(
    calls.some((call) => call.includes('the answer')),
    false,
  );
});
