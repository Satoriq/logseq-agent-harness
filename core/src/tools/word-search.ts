import type { GraphPort } from '../contracts/graph-port.ts';
import type { GNode, PropertyInfo } from '../graph/graph-entities.ts';
import { GraphError } from '../graph/graph-query.ts';
import { showsWord } from '../policy/privacy-redaction.ts';
import { weighedByRarity } from './word-rarity.ts';
import type { ReadShownBlocks } from './word-rarity.ts';
import {
  CHINESE_FUNCTION_WORDS,
  CYRILLIC_CUT,
  ENGLISH_ENDINGS,
  FUNCTION_WORDS,
  MAX_SEARCH_WORDS,
  MIN_SHARE_OF_BEST,
  MIN_STEM_CHARS,
  MIN_WORD_CHARS,
  NUMBER_BONUS,
} from './word-search-constants.ts';

/** Letters and digits, with the signs inside a number or name: 1,050 or 3/4 or node.js. */
const WORD = /[\p{L}\p{N}]+(?:[.,/'’_-][\p{L}\p{N}]+)*/gu;
/** Japanese has no spaces, but a new word often starts where the script changes: キッチン|の|予算. */
const SCRIPT_RUNS =
  /\p{Script=Han}+|[\p{Script=Hiragana}ー]+|[\p{Script=Katakana}ー]+|[^\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}ー]+/gu;
/** Chinese has no spaces either, so its words are looked up as pairs of characters. */
const HAN = /^\p{Script=Han}+$/u;
const CHINESE_FUNCTION_WORD = new RegExp(CHINESE_FUNCTION_WORDS.replaceAll(' ', '|'), 'u');
const DIGIT = /\p{N}/u;
const ENGLISH_WORD = /^[a-z]+$/u;
const CYRILLIC_WORD = /^\p{Script=Cyrillic}+$/u;
const QUOTES_AROUND = /^["'“”«»]+|["'“”«»]+$/gu;

/** `stem` is what is looked up. `weight` is how much the word says about a block. */
export type SearchWord = { word: string; stem: string; weight: number };
export type WordQuery = { phrase: string; words: readonly SearchWord[] };

/** How well a block fits. `words` decides whether it is shown at all, `total` where. */
type Score = { words: number; total: number };
const NO_SCORE: Score = { words: 0, total: 0 };

type WordReader = Pick<GraphPort<GNode, PropertyInfo>, 'searchBlocks' | 'blocksWithWords'>;
/** A block that the reader may see, with its text as the reader sees it. */
export type ShownBlock = { node: GNode; text: string };
type RankedBlock = ShownBlock & { score: Score };

function characterPairs(text: string): string[] {
  const characters = [...text];
  if (characters.length <= MIN_WORD_CHARS) return [text];

  return characters.slice(1).map((character, index) => `${characters[index] ?? ''}${character}`);
}

const hanWords = (text: string): string[] => text.split(CHINESE_FUNCTION_WORD).flatMap(characterPairs);

export function stemOf(word: string): string {
  if (CYRILLIC_WORD.test(word) && word.length >= CYRILLIC_CUT.minChars) {
    return word.slice(0, word.length >= CYRILLIC_CUT.longFrom ? -CYRILLIC_CUT.long : -CYRILLIC_CUT.short);
  }

  if (!ENGLISH_WORD.test(word)) return word;

  const ending = ENGLISH_ENDINGS.find((end) => word.endsWith(end) && word.length - end.length >= MIN_STEM_CHARS);
  return ending ? word.slice(0, -ending.length) : word;
}

/**
 * The words worth looking up. The weight is the length of a word, until `weighedByRarity` knows more.
 */
export function wordQuery(query: string): WordQuery {
  const phrase = query.trim().replace(QUOTES_AROUND, '').trim().toLowerCase();
  const parts = searchableTokens(phrase);
  const words = [...new Set(parts)]
    .map((word) => ({
      word,
      stem: stemOf(word),
      weight: word.length + (DIGIT.test(word) ? NUMBER_BONUS : 0),
    }))
    .sort((first, second) => second.weight - first.weight);
  return { phrase, words: words.slice(0, MAX_SEARCH_WORDS) };
}

/** Full field token stream, retaining repeated terms. */
export function searchableTokens(text: string): string[] {
  return (text.toLowerCase().match(WORD) ?? [])
    .flatMap((word) => word.match(SCRIPT_RUNS) ?? [])
    .flatMap((part) => (HAN.test(part) ? hanWords(part) : [part]))
    .filter((word) => word.length >= MIN_WORD_CHARS && !FUNCTION_WORDS.has(word));
}

/** Counts the phrase only where all its words count too, so it lifts a block and never hides another. */
function scoreOf({ phrase, words }: WordQuery, has: (text: string) => boolean): Score {
  const hasPhrase = has(phrase);
  if (words.length === 0) return hasPhrase ? { words: 1, total: 1 } : NO_SCORE;

  const sum = (some: readonly SearchWord[]): number => some.reduce((total, { weight }) => total + weight, 0);
  const found = sum(words.filter(({ stem }) => has(stem)));
  return { words: found, total: found + (hasPhrase ? sum(words) : 0) };
}

/** How well a text fits a search, by the words that this reader can see in it. */
export const scoreOfText = (query: WordQuery, shownText: string): Score =>
  scoreOf(query, (word) => showsWord(shownText, word));

const isTooMany = (error: unknown): boolean => error instanceof GraphError && error.code === 'result-limit';

async function idsByText(reader: WordReader, texts: readonly string[]): Promise<ReadonlyMap<string, Set<number>>> {
  const [inText, inLinks] = await Promise.all([
    reader.blocksWithWords(texts).catch(async (error: unknown) => {
      if (!isTooMany(error)) throw error;

      return new Map(await Promise.all(texts.map(async (text) => [text, await reader.searchBlocks(text)] as const)));
    }),
    // Without the names of links, a search still finds everything that is in the text.
    reader.blocksWithWords(texts, 'linkedNames').catch((error: unknown) => {
      if (!isTooMany(error)) throw error;

      return new Map<string, number[]>();
    }),
  ]);
  return new Map(texts.map((text) => [text, new Set([...(inText.get(text) ?? []), ...(inLinks.get(text) ?? [])])]));
}

/**
 * Orders the blocks that have words of a search. The graph knows which blocks have a word, but not who may see it: a
 * word can stand in the name of a private page that an open note links to. So its score is only the highest one
 * possible, and the real one comes from the text that the reader sees.
 */
export class WordRanking {
  readonly ids: readonly number[];
  readonly #query: WordQuery;
  readonly #highest: ReadonlyMap<number, number>;
  #waiting: RankedBlock[] = [];
  #best = 0;

  private constructor(query: WordQuery, highest: ReadonlyMap<number, number>) {
    this.#query = query;
    this.#highest = highest;
    this.ids = [...highest].sort((first, second) => second[1] - first[1] || second[0] - first[0]).map(([id]) => id);
  }

  static async of(reader: WordReader, words: WordQuery, readShownBlocks: ReadShownBlocks): Promise<WordRanking> {
    const texts = [...new Set([words.phrase, ...words.words.map(({ stem }) => stem)])];
    const found = await idsByText(reader, texts);
    const query = await weighedByRarity(words, found, readShownBlocks);
    const ids = new Set([...found.values()].flatMap((some) => [...some]));
    const scores = [...ids].map((id): [number, number] => [
      id,
      scoreOf(query, (text) => found.get(text)?.has(id) ?? false).total,
    ]);
    return new WordRanking(query, new Map(scores.filter(([, total]) => total > 0)));
  }

  /** Takes the next blocks, and gives those that no later block can pass. `nextId` is the first one still to come. */
  add(blocks: readonly ShownBlock[], nextId: number | undefined): { nodes: GNode[]; isComplete: boolean } {
    const scored = blocks.map((block): RankedBlock => ({ ...block, score: scoreOfText(this.#query, block.text) }));
    this.#best = Math.max(this.#best, ...scored.map(({ score }) => score.words));
    const least = this.#best * MIN_SHARE_OF_BEST;
    const highestToCome = nextId === undefined ? 0 : (this.#highest.get(nextId) ?? 0);
    const fitting = [...this.#waiting, ...scored]
      .filter(({ score }) => score.words > 0 && score.words >= least)
      .sort((first, second) => second.score.total - first.score.total || second.node.id - first.node.id);
    // Of blocks that fit as well, the newest comes first, whatever batch it was in. Otherwise a guess at a private name
    // in a link would load that block earlier, and its place would tell that the guess was right.
    const isReady = ({ node, score }: RankedBlock): boolean =>
      score.total > highestToCome || (score.total === highestToCome && node.id > (nextId ?? -1));
    this.#waiting = fitting.filter((block) => !isReady(block));
    return {
      nodes: fitting.filter(isReady).map(({ node }) => node),
      isComplete: this.#waiting.length === 0 && highestToCome < least,
    };
  }
}

/** The words of the search that stand in none of these texts. */
export function missingWords({ words }: WordQuery, texts: readonly string[]): string[] {
  return words.filter(({ stem }) => !texts.some((text) => showsWord(text, stem))).map(({ word }) => word);
}
