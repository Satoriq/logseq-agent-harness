import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ChatEventStream } from '../src/transport/orchestrator-client/chat-event-stream.ts';
import type { OrchestratorTransport } from '../src/transport/orchestrator-client/orchestrator-transport.ts';

const LAST_SEEN = 20;
const jobEvent = (epoch: string, seq: number, id: string) => ({
  seq,
  epoch,
  ts: 1,
  type: 'jobs.changed',
  data: { id },
});
const hello = (epoch: string) => ({ seq: 0, epoch, ts: 1, type: 'log.hello', data: {} });
const cursorIn = (path: string): number => Number(/after=(\d+)/u.exec(path)?.[1]);

/** The first read is the old Orchestrator, the second finds none, and the next ones are the new Orchestrator, which has one event. */
async function eventsAfterRestart(mode: 'direct' | 'proxy'): Promise<{ ids: string[]; cursors: number[] }> {
  const ids: string[] = [];
  const cursors: number[] = [];
  const isDone = Promise.withResolvers<void>();

  const answer = (path: string) => {
    cursors.push(cursorIn(path));
    if (cursors.length === 2) throw new Error('connection refused');

    const isOld = cursors.length === 1;
    const epoch = isOld ? 'old' : 'new';
    const all = [isOld ? jobEvent(epoch, LAST_SEEN, 'before') : jobEvent(epoch, 1, 'after')];
    return { epoch, gap: false, events: all.filter(({ seq }) => seq > cursorIn(path)) };
  };

  const transport = {
    mode,
    fallBackToProxy: () => false,
    request: async ({ path }: { path: string }) => answer(path),
    openStream: async (path: string) => {
      const { epoch, events } = answer(path);
      const frames = [hello(epoch), ...events].map((event) => `data: ${JSON.stringify(event)}\n\n`);
      return new Blob(frames).stream();
    },
  };
  const stream = new ChatEventStream(transport as unknown as OrchestratorTransport, {
    chatId: 'inbox',
    after: 0,
    subscriber: {
      onState: () => undefined,
      onEvent: (event) => {
        if (event.type !== 'jobs.changed') return;

        ids.push(event.data.id);
        if (event.data.id !== 'after') return;

        stream.stop();
        isDone.resolve();
      },
    },
  });
  void stream.run();
  await isDone.promise;
  return { ids, cursors };
}

for (const mode of ['direct', 'proxy'] as const) {
  test(`${mode}: a restarted Orchestrator is read from its first event`, { timeout: 10_000 }, async () => {
    const { ids, cursors } = await eventsAfterRestart(mode);
    assert.deepEqual(ids, ['before', 'after']);
    assert.equal(cursors.at(-1), 0);
  });
}

for (const mode of ['direct', 'proxy'] as const) {
  test(`${mode}: a stopped stream hands over nothing it was still waiting for`, async () => {
    const answer = Promise.withResolvers<void>();
    const event = jobEvent('same', 1, 'late');
    const seen: string[] = [];
    const transport = {
      mode,
      fallBackToProxy: () => false,
      request: async () => {
        await answer.promise;
        return { epoch: 'same', gap: false, events: [event] };
      },
      openStream: async () => {
        await answer.promise;
        return new Blob([`data: ${JSON.stringify(event)}\n\n`]).stream();
      },
    };
    const stream = new ChatEventStream(transport as unknown as OrchestratorTransport, {
      chatId: 'inbox',
      after: 0,
      subscriber: { onState: () => undefined, onEvent: ({ type }) => seen.push(type) },
    });
    const running = stream.run();
    stream.stop();
    answer.resolve();
    await running;
    assert.deepEqual(seen, []);
  });
}
