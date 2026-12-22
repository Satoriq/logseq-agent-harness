/** Longer blocks are hard to read, and note search finds a place in them less well. */
const MAX_BLOCK_CHARACTERS = 1_500;
const SENTENCE_END = /[.!?…]["'”’)]*\s/gu;

/** Cuts after a sentence where there is one, else after a word. */
export function splitLongText(text: string): string[] {
  const pieces: string[] = [];
  let rest = text.trim();

  while (rest.length > MAX_BLOCK_CHARACTERS) {
    const start = rest.slice(0, MAX_BLOCK_CHARACTERS);
    const sentence = [...start.matchAll(SENTENCE_END)].at(-1);
    const cut = sentence ? sentence.index + sentence[0].length : start.lastIndexOf(' ') + 1 || MAX_BLOCK_CHARACTERS;
    pieces.push(rest.slice(0, cut).trim());
    rest = rest.slice(cut).trim();
  }

  return rest === '' ? pieces : [...pieces, rest];
}
