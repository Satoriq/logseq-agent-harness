import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  dictationButtonClassName,
  insertDictatedText,
  isBlockedRecording,
  isDictationButtonEnabled,
  isSilentRecording,
  microphoneErrorText,
  peakDecibels,
} from '../src/chat/dictation-button/dictation-decisions.ts';
import {
  DICTATION_TEXT,
  formatDictationElapsed,
  SOUND_SETTINGS,
} from '../src/chat/dictation-button/dictation-button-constants.ts';
import { mixToMono } from '../src/chat/dictation-button/recording-audio.ts';

test('dictated text goes in at the caret with single spaces around it', () => {
  assert.deepEqual(insertDictatedText({ value: '', start: 0, end: 0 }, 'Hello'), { value: 'Hello', caret: 5 });
  assert.deepEqual(insertDictatedText({ value: 'Say', start: 3, end: 3 }, 'hello'), {
    value: 'Say hello',
    caret: 9,
  });
  assert.deepEqual(insertDictatedText({ value: 'Say  now', start: 4, end: 4 }, 'it'), {
    value: 'Say it now',
    caret: 6,
  });
  assert.deepEqual(insertDictatedText({ value: 'ab', start: 1, end: 1 }, 'X'), { value: 'a X b', caret: 4 });
});

test('dictated text replaces a selection', () => {
  assert.deepEqual(insertDictatedText({ value: 'one two three', start: 4, end: 7 }, 'TWO'), {
    value: 'one TWO three',
    caret: 7,
  });
});

test('microphone failures get a plain explanation', () => {
  const { windows } = SOUND_SETTINGS;
  assert.equal(microphoneErrorText({ name: 'NotAllowedError' }, windows), DICTATION_TEXT.microphoneRefused(windows));
  assert.match(microphoneErrorText({ name: 'SecurityError' }, windows), /Let desktop apps access your microphone/u);
  assert.equal(microphoneErrorText({ name: 'NotFoundError' }, windows), DICTATION_TEXT.noMicrophone);
  assert.equal(microphoneErrorText(new Error('weird'), windows), DICTATION_TEXT.microphoneFailed);
  assert.equal(microphoneErrorText(null, windows), DICTATION_TEXT.microphoneFailed);
});

test('the button shows its phase and takes clicks only to start or stop', () => {
  assert.match(dictationButtonClassName('recording'), /lsai-dictate-recording/u);
  assert.match(dictationButtonClassName('transcribing'), /lsai-dictate-working/u);
  assert.doesNotMatch(dictationButtonClassName('idle'), /recording|working/u);
  assert.equal(isDictationButtonEnabled('idle'), true);
  assert.equal(isDictationButtonEnabled('recording'), true);
  assert.equal(isDictationButtonEnabled('starting'), false);
  assert.equal(isDictationButtonEnabled('transcribing'), false);
});

test('elapsed time reads as minutes and seconds', () => {
  assert.equal(formatDictationElapsed(0), '0:00');
  assert.equal(formatDictationElapsed(7.9), '0:07');
  assert.equal(formatDictationElapsed(125), '2:05');
});

test('channels are averaged into one', () => {
  assert.deepEqual(
    [
      ...mixToMono(
        [
          [1, 0.5],
          [0, 0.5],
        ],
        2,
      ),
    ],
    [0.5, 0.5],
  );
  assert.deepEqual([...mixToMono([[0.25, -0.25]], 2)], [0.25, -0.25]);
});

test('a recording is measured by its loudest sample, and microphone noise alone counts as silence', () => {
  assert.equal(peakDecibels(Float32Array.of(0, 0.5, -1)), 0);
  assert.equal(peakDecibels(Float32Array.of(0.1, -0.01)), -20);
  assert.equal(peakDecibels(new Float32Array(8)), -120);
  // AirPods' noise floor in a quiet room peaked at 0.003 (−50 dB).
  const noise = Float32Array.from({ length: 16_000 }, (_, index) => 0.003 * Math.sin(index));
  assert.equal(isSilentRecording(noise), true);
  const speech = Float32Array.from({ length: 16_000 }, (_, index) => (index === 8000 ? -0.2 : 0.003));
  assert.equal(isSilentRecording(speech), false);
});

test('the silence and nothing-heard notices name the microphone and its level', () => {
  const { macos, linux } = SOUND_SETTINGS;
  assert.match(DICTATION_TEXT.silent({ device: 'AirPods', decibels: -52 }, macos), /AirPods.*-52 dB.*System Settings/u);
  const heard = DICTATION_TEXT.nothingHeard({ device: 'USB Microphone', decibels: -18 }, linux);
  assert.match(heard, /USB Microphone.*-18 dB/u);
  assert.doesNotMatch(heard, /System Settings/u, 'only a Mac has those');
});

test('exact zeros mean macOS blocked the microphone; real microphone noise never is', () => {
  assert.equal(isBlockedRecording(new Float32Array(16_000)), true);
  assert.equal(isBlockedRecording(Float32Array.of(0, 0, 0.0001, 0)), false);
});
