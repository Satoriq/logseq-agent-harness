import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { RagChunk } from '../../core/src/rag/rag-chunker.ts';
import { embeddingOf, fragmentHash, isPieceHash } from '../src/engine/native-rag/fragment-hash.ts';
import { cutIntoPieces, withPieces } from '../src/engine/native-rag/note-pieces.ts';
import { sha256Hex } from '../src/engine/native-rag/text-hash.ts';
import { toFloat16 } from '../src/engine/native-rag/vector-codec.ts';
import { RagVectorStore } from '../src/engine/native-rag/vector-store.ts';
import { DEFAULT_NOTE_PIECE_SIZE } from '../src/settings/plugin-settings-schema/note-piece-settings-constants.ts';
import { notePieceSizeForSetting } from '../src/settings/plugin-settings-schema/note-piece-settings.ts';

const SENTENCE = 'The builders came on Monday and measured every wall of the flat.';
const LONG_NOTE = Array.from({ length: 10 }, (_, index) => `${index} ${SENTENCE}`).join(' ');

function chunk(ownText: string, overrides: Partial<RagChunk> = {}): RagChunk {
  const text = `Path: Flat › Renovation › ${ownText.slice(0, 90)}\n\nBlock: ${ownText}`;
  const uuid = '00000000-0000-4000-8000-000000000001';
  return {
    ...{ sourceUuid: uuid, pageId: 1, itemId: 2, ordinal: 0, updatedAt: 0, contextUuids: [uuid] },
    ...{ text, ownText, parentPath: 'Flat › Renovation', sourceHash: sha256Hex(text) },
    source: { uuid, label: 'Flat › Renovation' },
    ...overrides,
  };
}

test('pieces are whole sentences, at most the asked size, and lose no words', () => {
  const pieces = cutIntoPieces(LONG_NOTE, 200);
  assert.ok(pieces.length > 2);
  assert.equal(pieces.join(' '), LONG_NOTE);
  assert.ok(pieces.every((piece) => piece.endsWith('.') && piece.length <= 200 * 1.35));
});

test('a sentence longer than a piece is cut at a comma or a space, and text without spaces still ends', () => {
  const list = Array.from({ length: 30 }, (_, index) => `item ${index}`).join(', ');
  const pieces = cutIntoPieces(list, 100);
  assert.equal(pieces.join(' '), list);
  assert.equal(cutIntoPieces('x'.repeat(1_000), 100).join('').replaceAll(' ', '').length, 1_000);
  assert.deepEqual(cutIntoPieces('', 100), []);
});

test('Chinese is cut at its own full stops into pieces a third as long', () => {
  const note = '师傅星期一来量了公寓的每一面墙，也看了厨房的管道。'.repeat(8);
  const pieces = withPieces([chunk(note)], 200).slice(1);
  assert.ok(pieces.length > 1);
  assert.equal(pieces.map(({ text }) => text.split('Block: ')[1]).join(''), note);
  assert.ok(pieces.every(({ text }) => (text.split('Block: ')[1]?.length ?? 0) <= 90));
});

test('only long notes get pieces; each points at its note and names the page it is on', () => {
  const short = chunk(SENTENCE, { sourceUuid: 'short' });
  const all = withPieces([short, chunk(LONG_NOTE, { ordinal: 3 })], 200);
  const pieces = all.slice(2);
  assert.ok(pieces.length > 2);
  assert.ok(pieces.every(({ sourceUuid, ordinal }) => sourceUuid !== 'short' && ordinal === 3));
  assert.ok(pieces.every(({ text }) => text.startsWith('Path: Flat › Renovation\n\nBlock: ')));
  assert.deepEqual(withPieces([short, chunk(LONG_NOTE)], 0).length, 2, 'off');
});

test('a piece is marked in its hash, which still says how its vector was made', () => {
  const [note, piece] = withPieces([chunk(LONG_NOTE)], 200);
  assert.ok(note && piece);

  for (const embedding of [1, 2]) {
    assert.equal(isPieceHash(fragmentHash(note, embedding)), false);
    assert.equal(isPieceHash(fragmentHash(piece, embedding)), true);
    assert.equal(embeddingOf(fragmentHash(piece, embedding)), embedding);
  }
});

test('with the same vector, a whole note ranks a little above a piece', () => {
  const store = new RagVectorStore();
  const vector = toFloat16([1, 0]);
  store.setPage(1, 0, [
    { uuid: 'piece', ordinal: 2, hash: 'pabc', vector },
    { uuid: 'whole', ordinal: 0, hash: 'abc', vector },
  ]);
  const hits = store.search(Float32Array.from([1, 0]), 5);
  assert.deepEqual(
    hits.map(({ uuid, ordinal, score }) => [uuid, ordinal, Number(score.toFixed(2))]),
    [
      ['whole', 0, 1],
      ['piece', 2, 0.98],
    ],
  );
});

test('an unknown saved size counts as the recommended one, and 0 stays off', () => {
  assert.equal(notePieceSizeForSetting(0), 0);
  assert.equal(notePieceSizeForSetting(140), 140);
  for (const saved of [undefined, null, '140', 7])
    assert.equal(notePieceSizeForSetting(saved), DEFAULT_NOTE_PIECE_SIZE);
});
