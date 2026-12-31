import type { RagChunk } from '../../../../core/src/rag/rag-chunker.ts';
import { PIECE_HASH_MARK } from './fragment-hash.ts';
import { sha256Hex } from './text-hash.ts';

/**
 * One vector for a long note says what the note is about as a whole, so one sentence in it is hard to find.
 * Each part of a long note therefore gets vectors of its own, next to the usual one. A piece carries the id and the
 * fragment number of the note it is from: search still shows the note, never the piece.
 */

/** Cutting a note that is only a little longer than one piece finds nothing new. */
const LONG_NOTE_SHARE = 1.35;
/** A shorter rest joins the piece before it. */
const MIN_LAST_PIECE_SHARE = 0.3;
/** A long sentence is cut at a comma past this share of the piece, or else at a space. */
const MIN_COMMA_SHARE = 0.4;
/** Without a space near the end, such as in a long link, the text is cut here. */
const FORCED_CUT_SHARE = 0.6;

const SENTENCE_END = /(?<=[.!?])\s+|(?<=[。！？])/u;
const UNSPACED_CHARACTER = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}]/gu;
/** Chinese and Japanese say in one character what takes about three letters elsewhere. */
const LETTERS_PER_UNSPACED_CHARACTER = 3;
const MIN_UNSPACED_SHARE = 0.3;

function isUnspaced(text: string): boolean {
  return (text.match(UNSPACED_CHARACTER)?.length ?? 0) > text.length * MIN_UNSPACED_SHARE;
}

/** Where to cut a sentence that is longer than one piece. */
function cutPosition(sentence: string, size: number): number {
  const comma = Math.max(sentence.lastIndexOf(', ', size - 1), sentence.lastIndexOf('，', size - 1));
  if (comma > size * MIN_COMMA_SHARE) return comma + 1;

  const space = sentence.lastIndexOf(' ', size);
  return Math.max(space, Math.ceil(size * FORCED_CUT_SHARE));
}

function sentenceParts(text: string, size: number): string[] {
  return text.split(SENTENCE_END).flatMap((sentence) => {
    const parts: string[] = [];
    let rest = sentence.trim();

    while (rest.length > size) {
      const end = cutPosition(rest, size);
      parts.push(rest.slice(0, end).trim());
      rest = rest.slice(end).trim();
    }

    return rest === '' ? parts : [...parts, rest];
  });
}

/** Whole sentences, as many as fit into `size` characters each. */
export function cutIntoPieces(text: string, size: number): string[] {
  const joint = isUnspaced(text) ? '' : ' ';
  const pieces: string[] = [];

  for (const part of sentenceParts(text, size)) {
    const last = pieces.at(-1);
    const joined = last === undefined ? part : `${last}${joint}${part}`;
    if (last === undefined || joined.length > size) pieces.push(part);
    else pieces[pieces.length - 1] = joined;
  }

  const rest = pieces.at(-1) ?? '';
  if (pieces.length < 2 || rest.length >= size * MIN_LAST_PIECE_SHARE) return pieces;

  const whole = pieces.slice(0, -1);
  return [...whole.slice(0, -1), `${whole.at(-1) ?? ''}${joint}${rest}`];
}

function piecesOf(chunk: RagChunk, noteLength: number, letters: number): RagChunk[] {
  const { ownText, parentPath } = chunk;
  const size = isUnspaced(ownText) ? Math.round(letters / LETTERS_PER_UNSPACED_CHARACTER) : letters;
  if (noteLength <= size * LONG_NOTE_SHARE) return [];

  return cutIntoPieces(ownText, size).map((piece) => {
    const text = `${parentPath ? `Path: ${parentPath}\n\n` : ''}Block: ${piece}`;
    return { ...chunk, text, sourceHash: `${PIECE_HASH_MARK}${sha256Hex(text)}` };
  });
}

/** The fragments, and after them the pieces of every long note. A size of 0 adds none. */
export function withPieces(chunks: readonly RagChunk[], size: number): RagChunk[] {
  if (size <= 0) return [...chunks];

  const noteLengths = new Map<string, number>();

  for (const { sourceUuid, ownText } of chunks) {
    noteLengths.set(sourceUuid, (noteLengths.get(sourceUuid) ?? 0) + ownText.length);
  }

  return [...chunks, ...chunks.flatMap((chunk) => piecesOf(chunk, noteLengths.get(chunk.sourceUuid) ?? 0, size))];
}
