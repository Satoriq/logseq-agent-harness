/** The most words looked up for one search. Every word costs a comparison with every block. */
export const MAX_SEARCH_WORDS = 24;
/** One letter or digit is in nearly every block. */
export const MIN_WORD_CHARS = 2;
/** Numbers and codes are short, but say more than a word of the same length. */
export const NUMBER_BONUS = 3;

/** A block needs at least this part of the best block's score. Measured: 40% fewer results, one point fewer found. */
export const MIN_SHARE_OF_BEST = 0.5;

/** What remains of a word without its ending has to be long enough to still mean something. */
export const MIN_STEM_CHARS = 4;
export const ENGLISH_ENDINGS = ['ing', 'ed', 'es', 's', 'ion', 'e'] as const;
/** Cyrillic endings change with the case, so the last letters are cut, whatever they are. */
export const CYRILLIC_CUT = { minChars: 5, longFrom: 7, short: 1, long: 2 } as const;

/** English words that say nothing about what a note is about. */
export const FUNCTION_WORDS: ReadonlySet<string> = new Set(
  (
    'a an the of in on at to for from by with and or is are was were be been do does did how what when where which ' +
    'who whom why i we you he she it they me my our your us not no can could should would will has have had this ' +
    'that these those there as if about into than then so any some much many long'
  ).split(' '),
);

export const SEARCH_TEXT = {
  description:
    'Find blocks by words. The words can stand apart, in any order, also in the names of linked pages; the ending of ' +
    'a word may differ. Blocks with the whole phrase come first, then those with most of the words. Results include ' +
    'breadcrumb paths, direct children, and block IDs by default so a matching question includes its answer context.',
  query: 'Two to five telling words, or a name, number or phrase',
  missing: (words: readonly string[]): string => `In none of these results: ${words.join(', ')}`,
} as const;
