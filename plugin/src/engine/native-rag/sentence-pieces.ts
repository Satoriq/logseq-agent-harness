/** Where a sentence or a line ends. Many notes have no full stop, so a line break counts too. */
const SENTENCE_END = /\n|(?<=[.!?])\s+|(?<=[。！？])/u;
const UNSPACED_SENTENCE_END = /[。！？]$/u;
const COMMAS = [', ', '; ', '，', '；'] as const;

/** Text without full stops can go on for a whole page: past this many pieces' length, it is cut inside. */
const LONGEST_SENTENCE_PIECES = 2;
/** A comma before this share of the piece would leave too little text. */
const MIN_COMMA_SHARE = 0.4;
/** A shorter rest says too little to be found, so it joins the piece before it. */
const MIN_LAST_PIECE_SHARE = 0.3;

/** After a comma, or else between two words. Only a word longer than a piece, such as a link, is cut itself. */
function cutPosition(sentence: string, size: number): number {
  const comma = Math.max(...COMMAS.map((mark) => sentence.lastIndexOf(mark, size - 1)));
  if (comma > size * MIN_COMMA_SHARE) return comma + 1;

  const space = sentence.lastIndexOf(' ', size);
  return space > 0 ? space : size;
}

function cutLongSentence(sentence: string, size: number): string[] {
  if (sentence.length <= size * LONGEST_SENTENCE_PIECES) return [sentence];

  const parts: string[] = [];
  let rest = sentence;

  while (rest.length > size) {
    const end = cutPosition(rest, size);
    parts.push(rest.slice(0, end).trim());
    rest = rest.slice(end).trim();
  }

  return rest === '' ? parts : [...parts, rest];
}

function join(first: string, second: string): string {
  return `${first}${UNSPACED_SENTENCE_END.test(first) ? '' : ' '}${second}`;
}

function withoutShortRest(pieces: readonly string[], size: number): string[] {
  const rest = pieces.at(-1) ?? '';
  const others = pieces.slice(0, -1);
  const previous = others.at(-1);
  if (previous === undefined || rest.length >= size * MIN_LAST_PIECE_SHARE) return [...pieces];

  return [...others.slice(0, -1), join(previous, rest)];
}

/** Whole sentences, added until a piece has `size` characters. The sentence that goes past `size` stays whole. */
export function cutIntoSentencePieces(text: string, size: number): string[] {
  const sentences = text
    .split(SENTENCE_END)
    .map((sentence) => sentence.trim())
    .filter((sentence) => sentence !== '')
    .flatMap((sentence) => cutLongSentence(sentence, size));
  const pieces: string[] = [];

  for (const sentence of sentences) {
    const last = pieces.at(-1);
    if (last === undefined || last.length >= size) pieces.push(sentence);
    else pieces[pieces.length - 1] = join(last, sentence);
  }

  return withoutShortRest(pieces, size);
}
