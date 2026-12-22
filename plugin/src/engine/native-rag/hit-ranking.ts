import type { GNode } from '../../../../core/src/graph/graph-entities.ts';
import type { SearchWithin } from './vector-store.ts';
import type { SdkGraphPort } from '../sdk-graph/index.ts';
import type { RagChunker } from '../../../../core/src/rag/rag-chunker.ts';
import { HIDDEN_MARK } from '../../../../core/src/policy/privacy-redaction.ts';
const EXACT_CANDIDATES = 30;
const MAX_PROJECT_CANDIDATES = 1_000;
/** Exact-word lookup terms, and how they lift vector hits. */

const TRAILING_QUESTION = /[?？]$/u;
const HEADING_QUERY_ENDING = /(?:[?？]|,\s*description)$/u;
/** The dot inside a technical name, such as the one in Node.js. */
const DOT_IN_NAME = /(\p{L})\.(?=\p{L})/gu;
const HEADING_CHARS = { min: 3, max: 240 };

const QUOTED_PHRASE = /"([^"\n]{3,80})"/gu;

const SEARCH_WORD = /[\p{L}\p{N}][\p{L}\p{N}_-]{3,}/gu;

const EXACT_TERMS = 2;

/**
 * What a word found in only one block adds to that block's score. Measured 2026-12-22 on 63 questions: enough
 * to tell INV-3107 from INV-3170, too little for a shared common word to pass a note that fits by meaning.
 */
const WORD_BONUS = 0.05;

/** Above every meaning score with its word bonuses. */
const HEADING_SCORE = 2;

const EXACT_STOPWORDS = new Set([
  'about',
  'after',
  'again',
  'also',
  'because',
  'before',
  'between',
  'block',
  'blocks',
  'could',
  'does',
  'from',
  'have',
  'into',
  'just',
  'logseq',
  'more',
  'note',
  'notes',
  'page',
  'pages',
  'please',
  'should',
  'some',
  'tell',
  'than',
  'that',
  'their',
  'them',
  'then',
  'there',
  'these',
  'they',
  'this',
  'those',
  'what',
  'when',
  'where',
  'which',
  'while',
  'with',
  'would',
  'your',
  'about',
  'find',
  'show',
  'search',
  'list',
  'summarize',
]);

/** Distinctive words (and quoted phrases) worth an exact DB lookup, longest first. */
export function exactTerms(query: string): string[] {
  const quoted = [...query.matchAll(QUOTED_PHRASE)].map((match) => (match[1] ?? '').trim().toLowerCase());
  const words = (query.toLowerCase().match(SEARCH_WORD) ?? []).filter((word) => !EXACT_STOPWORDS.has(word));
  return [...new Set([...quoted, ...words.sort((first, second) => second.length - first.length)])].slice(
    0,
    EXACT_TERMS,
  );
}

/** Look up the whole heading before common words fill the candidate budget. */
export function headingTerms(query: string): string[] {
  const phrase = query.trim().toLowerCase().replace(HEADING_QUERY_ENDING, '').trim();
  if (phrase.length < HEADING_CHARS.min || phrase.length > HEADING_CHARS.max) return [];

  // Technical names are often written both ways (Node.js and NodeJS).
  return [...new Set([phrase, compactName(phrase)])];
}

function compactName(text: string): string {
  return text.replace(DOT_IN_NAME, '$1');
}

export function matchesHeading(title: string, terms: readonly string[]): boolean {
  const heading = title.trim().toLowerCase().replace(TRAILING_QUESTION, '').trim();
  return terms.some((term) => compactName(term) === compactName(heading));
}

/** One candidate block: its score and the fragment to show. */
export type RankedHit = { uuid: string; score: number; ordinal: number };

export type ExactMatches = {
  /** How much the question's words say about each block that has them. */
  words: ReadonlyMap<string, number>;
  headings: ReadonlySet<string>;
};

/** For an index whose blocks can't be found by their words, such as pictures. */
export const NO_EXACT_MATCHES: ExactMatches = { words: new Map(), headings: new Set() };

/** How much a word says about a block: 1 when no other block has it, close to 0 when many do. */
const rarity = (blocks: number): number => (blocks === 0 ? 0 : 1 / (1 + Math.log2(blocks)));

/**
 * The blocks related to a question, best first: the vector hits at or above
 * `minScore`, lifted a little by the question's words. A shared word alone
 * ("Kyiv" in an unrelated note) is not enough to count as related.
 */
export function relatedHits(
  vectorHits: readonly RankedHit[],
  { words, headings }: ExactMatches,
  minScore: number,
): RankedHit[] {
  const related = vectorHits
    .filter((hit) => hit.score >= minScore && !headings.has(hit.uuid))
    .map((hit) => ({ ...hit, score: hit.score + WORD_BONUS * (words.get(hit.uuid) ?? 0) }))
    .sort((first, second) => second.score - first.score);
  // Start a complete heading at fragment zero so the question and its immediate answer stay together.
  return [...[...headings].map((uuid) => ({ uuid, ordinal: 0, score: HEADING_SCORE })), ...related];
}

/** The best matches. Inside a project they can be far down a list of the whole graph. */
async function candidates(graph: SdkGraphPort, ranked: readonly number[], within?: SearchWithin): Promise<GNode[]> {
  if (!within) return graph.byIds(ranked.slice(0, EXACT_CANDIDATES));

  const nodes = await graph.byIds(ranked.slice(0, MAX_PROJECT_CANDIDATES));
  return nodes
    .filter(({ pageId, uuid }) => within.pageIds.has(pageId ?? -1) || within.uuids.has(uuid?.toLowerCase() ?? ''))
    .slice(0, EXACT_CANDIDATES);
}

/**
 * Each term's blocks. Exact matching is an extra signal: a term too common to list (or any lookup
 * failure) just contributes nothing, without taking the other terms with it.
 */
async function blocksWithTerms(graph: SdkGraphPort, terms: readonly string[]): Promise<number[][]> {
  if (terms.length === 0) return [];

  const find = async (some: readonly string[]): Promise<number[][]> => {
    const found = await graph.blocksWithWords(some);
    return some.map((term) => found.get(term) ?? []);
  };

  try {
    return await find(terms);
  } catch {
    const separate = await Promise.all(terms.map((term) => find([term]).catch(() => [])));
    return terms.map((_term, index) => separate[index]?.[0] ?? []);
  }
}

type WeighedTerm = { term: string; blocks: readonly number[]; weight: number };

/**
 * Block ids, the most telling matches first. Full phrases fill the front of the bounded lookup, even
 * when a dotted spelling matches more individual words than its compact form.
 */
function rankedIds(terms: readonly WeighedTerm[], phrases: readonly string[]): number[] {
  const weights = new Map<number, number>();

  for (const { term, blocks, weight } of terms) {
    const priority = phrases.includes(term) ? terms.length + 1 : weight;
    for (const id of blocks) weights.set(id, (weights.get(id) ?? 0) + priority);
  }

  return [...weights.entries()].sort((first, second) => second[1] - first[1]).map(([id]) => id);
}

/** The blocks whose text contains the question's most distinctive words, or is the question itself. */
export async function exactMatches(
  query: string,
  graph: SdkGraphPort,
  { chunker, within }: { chunker: RagChunker; within?: SearchWithin | undefined },
): Promise<ExactMatches> {
  const phrases = headingTerms(query);
  const terms = [...new Set([...phrases, ...exactTerms(query)])];
  const found = await blocksWithTerms(graph, terms);
  const weighed = terms.map((term, index) => {
    const blocks = found[index] ?? [];
    return { term, blocks, weight: rarity(blocks.length) };
  });
  const ranked = rankedIds(weighed, phrases);
  if (ranked.length === 0) return NO_EXACT_MATCHES;

  const words = new Map<string, number>();
  const headings = new Set<string>();

  for (const { uuid, title } of await chunker.visibleTitles(await candidates(graph, ranked, within))) {
    const parts = title.toLowerCase().split(HIDDEN_MARK);
    // Only words this model may see count.
    const visible = weighed.filter(({ term }) => parts.some((part) => part.includes(term)));

    if (parts.length === 1 && matchesHeading(title, phrases)) headings.add(uuid);
    else if (visible.length > 0) {
      words.set(
        uuid,
        visible.reduce((sum, { weight }) => sum + weight, 0),
      );
    }
  }

  return { words, headings };
}
