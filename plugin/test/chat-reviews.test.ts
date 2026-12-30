import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { ApprovalRequest } from '../../core/src/contracts/approval.ts';
import { CLOUD_READERS_WARNING, withCloudReadersWarning } from '../../core/src/policy/cloud-readers.ts';
import type { EngineChatEvents } from '../src/app/plugin-engine-chat/chat-events.ts';
import { EngineChatReviews } from '../src/app/plugin-engine-chat/chat-reviews.ts';
import type { ActiveTurn } from '../src/app/plugin-engine-chat/types.ts';

const OTHER_WARNING = 'Creates a new page "Alpha".';
const CARD: ApprovalRequest = withCloudReadersWarning({
  ...{ tool: 'append_blocks', title: 'Add 1 block?', target: 'page "Open"' },
  ...{ body: { kind: 'blocks', text: '- Rent' }, warnings: [OTHER_WARNING] },
});

function reviews() {
  let count = 0;
  const events = { emit: () => undefined } as unknown as EngineChatEvents;
  return new EngineChatReviews({
    events,
    activeTurn: (chatId) => ({ chatId, turnId: 'turn', controller: new AbortController() }) as ActiveTurn,
    createId: () => `00000000-0000-4000-8000-${String(++count).padStart(12, '0')}`,
    now: () => 1,
  });
}

const idOf = (count: number): string => `00000000-0000-4000-8000-${String(count).padStart(12, '0')}`;

test('"Allow for this chat" hides only that warning, only in that chat, and the change still asks', async () => {
  const cards = reviews();
  const first = cards.request('chat-1', 'turn', CARD);
  assert.equal(cards.settle(idOf(1), 'apply-all', undefined), false);
  assert.equal(cards.settle(idOf(1), 'apply-chat', undefined), true);
  assert.equal((await first).decision.decision, 'apply');

  const second = cards.request('chat-1', 'turn', CARD);
  assert.equal(cards.settle(idOf(2), 'apply-chat', undefined), false, 'nothing left to allow');
  assert.equal(cards.settle(idOf(2), 'reject', undefined), true);
  const { view, decision } = await second;
  assert.deepEqual([view.warnings, view.offersChat, decision.decision], [[OTHER_WARNING], undefined, 'reject']);

  const other = cards.request('chat-2', 'turn', CARD);
  cards.settle(idOf(3), 'apply', undefined);
  assert.deepEqual((await other).view.warnings, [CLOUD_READERS_WARNING, OTHER_WARNING]);
  const again = cards.request('chat-2', 'turn', CARD);
  cards.settle(idOf(4), 'reject', undefined);
  assert.equal((await again).view.offersChat, true, 'plain Allow covers one change');
});
