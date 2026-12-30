import assert from 'node:assert/strict';
import { test } from 'node:test';
import { BRIDGE_EVENT, bridgeEvent } from '../../core/src/contracts/bridge-events.ts';
import { ChatStream } from '../src/chat/chat-view/chat-stream.ts';
import type { ChatStreamOptions } from '../src/chat/chat-view/chat-stream.ts';
import type { ChatState } from '../src/contracts/plugin-contracts.ts';
import type { BridgeClient, ChatSubscriber } from '../src/transport/bridge-client/index.ts';

const EPOCH = 'bridge-1';
const delta = (seq: number, text: string) =>
  bridgeEvent({ seq, epoch: EPOCH, ts: 1, turnId: 'turn' }, { type: BRIDGE_EVENT.textDelta, data: { text } });

/** A chat stream whose Bridge is played by the test. */
function followedChat(lastSeq: number) {
  const subscribers: ChatSubscriber[] = [];
  const stopped: number[] = [];
  const texts: string[] = [];
  const bridge = {
    chat: async () => ({ lastSeq, epoch: EPOCH, busy: true }) as ChatState,
    subscribe: (_chatId: string, _after: number, subscriber: ChatSubscriber) => {
      const index = subscribers.push(subscriber) - 1;
      return () => stopped.push(index);
    },
  } as unknown as BridgeClient;
  const ignore = (): void => undefined;
  const options: ChatStreamOptions = {
    ...{ bridge, onConn: ignore, onError: ignore, onBridgeRestart: ignore, show: ignore, showBlank: ignore },
    ...{ onRelease: ignore, onReplyLost: ignore, chatId: () => 'chat', isBusy: () => true, isVisible: () => true },
    onEvent: (event) => {
      if (event.type === BRIDGE_EVENT.textDelta) texts.push(event.data.text);
    },
  };
  return { stream: new ChatStream(options), bridge, subscribers, stopped, texts };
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
  const { stream, bridge, subscribers, stopped, texts } = followedChat(40);
  await stream.load();
  stream.follow(bridge, 'chat', 0);
  subscribers[1]?.onEvent(delta(1, 'first'));

  assert.deepEqual(stopped, [0]);
  assert.deepEqual(texts, ['first'], 'a new chat counts from the start again');
});
