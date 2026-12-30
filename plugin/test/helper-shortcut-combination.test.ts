import assert from 'node:assert/strict';
import test from 'node:test';
import { ShortcutCombination } from '../../helper/src/renderer/shortcut-combination.ts';
import type { CombinationChat } from '../../helper/src/renderer/shortcut-combination.ts';

function fixture({ typed = '', heard = 'hello', canSend = true, wasHidden = true } = {}) {
  const steps: string[] = [];
  const state = { text: typed, isOn: false, busy: false, canSend, transcribed: Promise.resolve() };
  const chat = {
    tab: { id: 'tab-1' },
    get busy() {
      return state.busy;
    },
    get draft() {
      return state.text === '' ? null : { text: state.text, attachments: [] };
    },
    get isDictating() {
      return state.isOn;
    },
    toggleMicrophone: async () => {
      steps.push(state.isOn ? 'mic off' : 'mic on');
      if (!state.isOn) {
        state.isOn = true;
        return;
      }

      await state.transcribed;
      state.isOn = false;
      state.text = [state.text, heard].filter(Boolean).join(' ');
    },
    send: async () => {
      steps.push(`send ${state.text}`);
      if (state.canSend) {
        state.text = '';
        state.busy = true;
      }
    },
  } as unknown as CombinationChat;
  const combination = new ShortcutCombination({
    chat: () => chat,
    hide: () => steps.push('hide'),
  });
  const press = () => combination.press({ wasHidden }, async () => undefined);
  return { combination, press, state, steps };
}

test('a press while waiting hides the app opened by the shortcut', async () => {
  const { press, steps } = fixture();
  for (let count = 0; count < 4; count += 1) await press();
  assert.deepEqual(steps, ['mic on', 'mic off', 'send hello', 'hide']);
});

test('an immediate reply starts another mic on, mic off, send cycle on the next presses', async () => {
  const { press, steps, state } = fixture();
  for (let count = 0; count < 3; count += 1) await press();
  state.busy = false;
  for (let count = 0; count < 3; count += 1) await press();
  assert.deepEqual(steps, ['mic on', 'mic off', 'send hello', 'mic on', 'mic off', 'send hello']);
});

test('showing the app again clears the hide step', async () => {
  const { combination, press, steps } = fixture();
  for (let count = 0; count < 3; count += 1) await press();
  combination.restart();
  await press();
  assert.equal(steps.at(-1), 'mic on');
});

test('an app that was already open stays open: the press after sending turns the mic on', async () => {
  const { press, steps } = fixture({ wasHidden: false });
  for (let count = 0; count < 4; count += 1) await press();
  assert.deepEqual(steps, ['mic on', 'mic off', 'send hello', 'mic on']);
});

test('a draft from before is not sent when nothing was heard', async () => {
  const { press, steps } = fixture({ typed: 'unfinished', heard: '' });
  for (let count = 0; count < 3; count += 1) await press();
  assert.deepEqual(steps, ['mic on', 'mic off', 'mic on']);
});

test('a press while the speech becomes text sends it once; more presses do nothing', async () => {
  const { press, steps, state } = fixture();
  await press();
  let finish = (): void => undefined;
  state.transcribed = new Promise((resolve) => {
    finish = resolve;
  });
  const presses = [press(), press(), press(), press()];
  finish();
  await Promise.all(presses);
  assert.deepEqual(steps, ['mic on', 'mic off', 'send hello']);
});

test('a message that could not go is tried again, and does not count as sent', async () => {
  const { press, steps } = fixture({ canSend: false });
  for (let count = 0; count < 4; count += 1) await press();
  assert.deepEqual(steps, ['mic on', 'mic off', 'send hello', 'send hello']);
});
