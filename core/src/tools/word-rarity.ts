import { showsWord } from '../policy/privacy-redaction.ts';
import { MAX_COUNTED_BLOCKS, RARITY_GRAPH_BLOCKS } from './word-search-constants.ts';
import type { ShownBlock, WordQuery } from './word-search.ts';

/** Those of these blocks that the reader may see, with their text as the reader sees it. */
export type ReadShownBlocks = (ids: readonly number[]) => Promise<ShownBlock[]>;

type WordCount = { stem: string; ids: readonly number[]; read: number; shown: number };

const isOpen = ({ ids, read, shown }: WordCount): boolean => read < ids.length && shown < MAX_COUNTED_BLOCKS;

/** Reads the next blocks of every word that is not known to be common yet, all in one read. */
async function countFurther(counts: readonly WordCount[], readShownBlocks: ReadShownBlocks): Promise<WordCount[]> {
  const batchOf = ({ ids, read }: WordCount): readonly number[] => ids.slice(read, read + MAX_COUNTED_BLOCKS);
  const blocks = await readShownBlocks([...new Set(counts.filter(isOpen).flatMap(batchOf))]);
  const textById = new Map(blocks.map(({ node, text }) => [node.id, text]));
  return counts.map((count) => {
    if (!isOpen(count)) return count;

    const batch = batchOf(count);
    const shown = batch.filter((id) => showsWord(textById.get(id) ?? '', count.stem)).length;
    return { ...count, read: count.read + batch.length, shown: count.shown + shown };
  });
}

/**
 * A rare word says more than a common one. Only blocks where the reader can see the word count. The graph's own number
 * of blocks includes private ones, and the order of the results would tell a model something about them.
 */
export async function weighedByRarity(
  { phrase, words }: WordQuery,
  found: ReadonlyMap<string, ReadonlySet<number>>,
  readShownBlocks: ReadShownBlocks,
): Promise<WordQuery> {
  // One word has nothing to be weighed against.
  if (words.length < 2) return { phrase, words };

  let counts = words.map(({ stem }): WordCount => ({ stem, ids: [...(found.get(stem) ?? [])], read: 0, shown: 0 }));
  while (counts.some(isOpen)) counts = await countFurther(counts, readShownBlocks);

  const weights = counts.map(({ shown }) =>
    Math.log(1 + RARITY_GRAPH_BLOCKS / Math.min(MAX_COUNTED_BLOCKS, Math.max(1, shown))),
  );
  return { phrase, words: words.map((word, index) => ({ ...word, weight: weights[index] ?? word.weight })) };
}
