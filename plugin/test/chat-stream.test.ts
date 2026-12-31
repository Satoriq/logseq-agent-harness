import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ORCHESTRATOR_EVENT, orchestratorEvent } from '../../core/src/contracts/orchestrator-events.ts';
import { ChatStream } from '../src/chat/chat-view/chat-stream.ts';
import type { ChatStreamOptions } from '../src/chat/chat-view/chat-stream.ts';
import type { ChatState } from '../src/contracts/plugin-contracts.ts';
import type { OrchestratorClient, ChatSubscriber } from '../src/transport/orchestrator-client/index.ts';

const EPOCH = 'orchestrator-1';
const delta = (seq: number, text: string) =>
  orchestratorEvent(
    { seq, epoch: EPOCH, ts: 1, turnId: 'turn' },
    { type: ORCHESTRATOR_EVENT.textDelta, data: { text } },
  );

/** A chat stream whose Orchestrator is played by the test. */
function followedChat(lastSeq: number) {
  const subscribers: ChatSubscriber[] = [];
  const stopped: number[] = [];
  const texts: string[] = [];
  const orchestrator = {
    chat: async () => ({ lastSeq, epoch: EPOCH, busy: true }) as ChatState,
    subscribe: (_chatId: string, _after: number, subscriber: ChatSubscriber) => {
      const index = subscribers.push(subscriber) - 1;
      return () => stopped.push(index);
    },
  } as unknown as OrchestratorClient;
  const ignore = (): void => undefined;
  const options: ChatStreamOptions = {
    ...{
      orchestrator,
      onConn: ignore,
      onError: ignore,
      onOrchestratorRestart: ignore,
      show: ignore,
      showBlank: ignore,
    },
    ...{ onRelease: ignore, onReplyLost: ignore, chatId: () => 'chat', isBusy: () => true, isVisible: () => true },
    onEvent: (event) => {
      if (event.type === ORCHESTRATOR_EVENT.textDelta) texts.push(event.data.text);
    },
  };
  return { stream: new ChatStream(options), orchestrator, subscribers, stopped, texts };
}

test('an event that was already drawn is not drawn again', async () => {
  const { stream, subscribers, texts } = followedChat(1);
  await stream.load();
  for (const event of [delta(1, 'old'), delta(2, 'a'), delta(3, 'b'), delta(2, 'a'), delta(3, 'b'), delta(4, 'c')]) {
    subscribers[0]?.onEvent(event);
  }

  assert.deepEqual(texts, ['a', 'b', 'c']);
});

test('following a chat again closes the stream before it', async () => {
  const { stream, orchestrator, subscribers, stopped, texts } = followedChat(40);
  await stream.load();
  stream.follow(orchestrator, 'chat', 0);
  subscribers[1]?.onEvent(delta(1, 'first'));

  assert.deepEqual(stopped, [0]);
  assert.deepEqual(texts, ['first'], 'a new chat counts from the start again');
});
