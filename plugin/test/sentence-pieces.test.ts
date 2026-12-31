import assert from 'node:assert/strict';
import { test } from 'node:test';
import { cutIntoSentencePieces } from '../src/engine/native-rag/sentence-pieces.ts';

const sentence = (letter: string, length: number): string => `${letter.repeat(length - 1)}.`;

test('the sentence that goes past the size stays whole, and the next one starts a new piece', () => {
  const [first, second, third, fourth] = ['a', 'b', 'c', 'd'].map((letter) => sentence(letter, 90));
  assert.deepEqual(cutIntoSentencePieces(`${first} ${second} ${third} ${fourth}`, 200), [
    `${first} ${second} ${third}`,
    fourth,
  ]);
});

test('the end of the text ends the last sentence without a full stop', () => {
  const text = `${sentence('a', 210)} Nobody has asked for the old lamps that stand in the storage room since May`;
  assert.deepEqual(cutIntoSentencePieces(text, 200), [
    sentence('a', 210),
    'Nobody has asked for the old lamps that stand in the storage room since May',
  ]);
});

test('a line break ends a sentence too', () => {
  const lines = ['a', 'b', 'c', 'd'].map((letter) => `${letter} word `.repeat(17).trim());
  assert.deepEqual(cutIntoSentencePieces(lines.join('\n'), 200), [
    `${lines[0]} ${lines[1]}`,
    `${lines[2]} ${lines[3]}`,
  ]);
});

test('a short rest joins the piece before it, and a short text is one piece', () => {
  assert.deepEqual(cutIntoSentencePieces(`${sentence('a', 210)} Done.`, 200), [`${sentence('a', 210)} Done.`]);
  assert.deepEqual(cutIntoSentencePieces('One. Two.', 200), ['One. Two.']);
  assert.deepEqual(cutIntoSentencePieces(' \n ', 200), []);
});

test('a very long text without full stops is cut after a comma or between words', () => {
  const words = 'the lamp shop opens late '.repeat(30).trim();
  const pieces = cutIntoSentencePieces(words, 200);
  assert.ok(pieces.length > 1);
  assert.equal(pieces.join(' '), words, 'no word is lost, repeated or cut');
  const clauses = 'the lamp shop opens late today, '.repeat(20).trim();
  for (const piece of cutIntoSentencePieces(clauses, 200)) assert.match(piece, /,$/u);
});

test('Chinese sentences end without a space, and only a word longer than a piece is cut itself', () => {
  const chinese = `${'灯'.repeat(120)}。`;
  assert.deepEqual(cutIntoSentencePieces(chinese.repeat(4), 200), [chinese.repeat(2), chinese.repeat(2)]);
  const link = `https://example.com/${'x'.repeat(480)}`;
  assert.equal(cutIntoSentencePieces(link, 200).join(''), link);
});
