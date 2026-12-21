import assert from 'node:assert/strict';
import { test } from 'node:test';
import { branchTitle, messagesThroughReply } from '../../core/src/contracts/chat-branch.ts';
import { branchChat } from '../src/chat/chat-view/branch-chat.ts';

test('a branch of a branch keeps one prefix', () => {
  assert.equal(branchTitle('Plans'), 'Branch: Plans');
  assert.equal(branchTitle(branchTitle('Plans')), 'Branch: Plans');
});

test('a branch ends with the reply it starts from', () => {
  const messages = [
    { id: '1', role: 'user' },
    { id: '2', role: 'assistant' },
    { id: '3', role: 'user' },
  ] as const;
  assert.deepEqual(messagesThroughReply(messages, '2'), messages.slice(0, 2));
  assert.equal(messagesThroughReply(messages, '3'), null);
  assert.equal(messagesThroughReply(messages, 'gone'), null);
});

test('a failed branch says why in the chat', async () => {
  const told: string[] = [];
  const onBranch = async (): Promise<void> => {
    throw new Error('not found');
  };
  await branchChat({ onBranch }, '2', (message) => told.push(message));
  assert.deepEqual(told, ['Could not branch this chat: not found']);
});
