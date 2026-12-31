import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ORCHESTRATOR_EVENT, orchestratorEvent, eventBody } from '../../core/src/contracts/orchestrator-events.ts';
import type { OrchestratorEventPayloads, OrchestratorEventType } from '../../core/src/contracts/orchestrator-events.ts';
import type { PendingApproval } from '../src/chat/approval-cards/types.ts';
import { chatStatus, outcomeAfterEvent, storedOutcome } from '../src/chat/chat-view/chat-status.ts';
import type { ChatState, StoredMessage } from '../src/contracts/plugin-contracts.ts';

const TURN_ID = 'turn';

function event<Type extends OrchestratorEventType>(type: Type, data: OrchestratorEventPayloads[Type]) {
  return orchestratorEvent({ seq: 1, epoch: 'before', ts: 1, turnId: TURN_ID }, eventBody(type, data));
}

const started = event(ORCHESTRATOR_EVENT.turnStart, { provider: 'claude', model: 'opus' });

function message(role: StoredMessage['role'], stopReason?: string): StoredMessage {
  return { id: role, role, ts: 1, parts: [], meta: { turnId: TURN_ID, ...(stopReason && { stopReason }) } };
}

function stored(parts: Partial<ChatState>): ChatState {
  const chat = { id: 'chat', title: 'Chat' } as ChatState['chat'];
  return { chat, messages: [], busy: false, queue: [], lastSeq: 1, epoch: 'now', ...parts };
}

function card(kind: PendingApproval['kind'], state: PendingApproval['state'] = 'waiting'): PendingApproval {
  return { id: kind, reviewable: true, kind, state };
}

test('a waiting card outranks the running reply, and a banned word outranks other cards', () => {
  assert.equal(chatStatus({ isBusy: true, cards: [card('change')], outcome: null, isSeen: true }), 'waiting');
  assert.equal(
    chatStatus({ isBusy: true, cards: [card('change'), card('banned')], outcome: null, isSeen: true }),
    'banned',
  );
  assert.equal(
    chatStatus({ isBusy: true, cards: [card('change', 'applying')], outcome: null, isSeen: true }),
    'working',
  );
  assert.equal(
    chatStatus({ isBusy: true, cards: [{ ...card('change'), reviewable: false }], outcome: null, isSeen: true }),
    'working',
  );
  assert.equal(chatStatus({ isBusy: false, cards: [], outcome: 'finished', isSeen: false }), 'finished');
  assert.equal(chatStatus({ isBusy: false, cards: [], outcome: 'finished', isSeen: true }), null);
  assert.equal(chatStatus({ isBusy: false, cards: [], outcome: 'failed', isSeen: true }), 'failed');
  assert.equal(chatStatus({ isBusy: false, cards: [], outcome: null, isSeen: true }), null);
});

test('events say how a reply ended, and your Stop leaves no status', () => {
  const end = (stopReason: string) => outcomeAfterEvent(null, event(ORCHESTRATOR_EVENT.turnEnd, { stopReason }));
  assert.equal(end('end'), 'finished');
  assert.equal(end('error'), 'failed');
  assert.equal(end('cancelled'), null);
  assert.equal(outcomeAfterEvent('finished', event(ORCHESTRATOR_EVENT.error, {})), 'failed');
  assert.equal(outcomeAfterEvent('failed', started), null);
  assert.equal(outcomeAfterEvent('finished', event(ORCHESTRATOR_EVENT.textDelta, { text: 'a' })), 'finished');
});

test('a stored chat shows how its newest reply ended', () => {
  assert.equal(storedOutcome(stored({})), null);
  assert.equal(storedOutcome(stored({ messages: [message('user'), message('assistant')] })), 'finished');
  assert.equal(storedOutcome(stored({ messages: [message('user'), message('assistant', 'error')] })), 'failed');
  assert.equal(storedOutcome(stored({ messages: [message('user'), message('assistant', 'cancelled')] })), null);
  assert.equal(storedOutcome(stored({ messages: [message('user'), message('assistant')], busy: true })), null);
});

test('a reply that a restart cut off counts as failed', () => {
  assert.equal(storedOutcome(stored({ messages: [message('user')], activity: [started] })), 'failed');
});
