import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ApprovalQueue } from '../../core/src/approvals/approval-queue.ts';
import type { ApprovalEventSink } from '../../core/src/approvals/approval-queue.ts';

class Events implements ApprovalEventSink {
  readonly events: { type: string; data: Record<string, unknown>; turnId?: string }[] = [];

  append(type: string, data: Record<string, unknown>, turnId?: string): void {
    this.events.push({ type, data, ...(turnId === undefined ? {} : { turnId }) });
  }
}

test('shared approval queue runs with only browser-safe event and identity ports', async () => {
  const events = new Events();
  const queue = new ApprovalQueue({
    events: () => events,
    requireUi: false,
    createId: () => 'approval-1',
    now: () => 7,
  });
  const waiting = queue.request('chat-1', 'turn-1', {
    tool: 'update_blocks',
    title: 'Edit one block',
    target: 'a visible block',
    body: { kind: 'diff', before: 'before', after: 'after' },
    warnings: [],
  });

  const [card] = queue.pending('chat-1');
  assert.equal(card?.id, 'approval-1');
  assert.equal(queue.decide('approval-1', 'apply-all'), true);
  const result = await waiting;
  assert.equal(result.decision.decision, 'apply');
  assert.equal(queue.isTrusted('turn-1'), true);
  assert.deepEqual(
    events.events.map((event) => event.type),
    ['approval.request', 'approval.applying'],
  );
});

test('"Allow for this chat" is an answer only for a card that offers it', async () => {
  const queue = new ApprovalQueue({ events: () => new Events(), requireUi: false, createId: () => 'approval-1' });
  const card = {
    ...{ tool: 'insert_blocks', title: 'Add a block', target: 'an open page' },
    ...{ body: { kind: 'text', text: 'Rent' }, warnings: [], alwaysAsk: true },
  } as const;

  const plain = queue.request('chat-1', 'turn-1', { ...card, warnings: [] });
  assert.equal(queue.decide('approval-1', 'apply-chat'), false);
  assert.equal(queue.decide('approval-1', 'reject'), true);
  assert.equal((await plain).decision.isForChat, undefined);

  const offered = queue.request('chat-1', 'turn-1', { ...card, warnings: [], offersChat: true });
  assert.equal(queue.decide('approval-1', 'apply-chat'), true);
  const { decision } = await offered;
  assert.deepEqual([decision.decision, decision.isForChat], ['apply', true]);
  assert.equal(queue.isTrusted('turn-1'), false, 'it is not "Apply all"');
});

test('allowing link additions does not trust other changes in the answer', async () => {
  const queue = new ApprovalQueue({ events: () => new Events(), requireUi: false, createId: () => 'link' });
  const waiting = queue.request('chat', 'turn', {
    tool: 'insert_blocks',
    title: 'Add link',
    target: 'Notes',
    body: { kind: 'blocks', text: '- https://example.org' },
    warnings: ['Contains 1 web link(s): https://example.org'],
    offersLinks: true,
  });
  assert.equal(queue.decide('link', 'apply-chat'), true);
  assert.equal((await waiting).decision.isForChat, true);
  assert.equal(queue.isTrusted('turn'), false);
});
