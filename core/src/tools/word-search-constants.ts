/** The most words looked up for one search. Every word costs a comparison with every block. */
export const MAX_SEARCH_WORDS = 24;
/** One letter or digit is in nearly every block. */
export const MIN_WORD_CHARS = 2;
/** Numbers and codes are short, but say more than a word of the same length. */
export const NUMBER_BONUS = 3;

/**
 * Stands for the size of a graph when rarity is measured. The real size would cost another read, and sizes from 3,000
 * to a million gave the same results in the search evals.
 */
export const RARITY_GRAPH_BLOCKS = 100_000;
/** A word in this many notes is common, and more notes change nothing. Measured: 50 and more score like no limit. */
export const MAX_COUNTED_BLOCKS = 100;

/** A block needs at least this part of the best block's score. Measured: 40% fewer results, one point fewer found. */
export const MIN_SHARE_OF_BEST = 0.5;

/** What remains of a word without its ending has to be long enough to still mean something. */
export const MIN_STEM_CHARS = 4;
export const ENGLISH_ENDINGS = ['ing', 'ed', 'es', 's', 'ion', 'e'] as const;
/** Cyrillic endings change with the case, so the last letters are cut, whatever they are. */
export const CYRILLIC_CUT = { minChars: 5, longFrom: 7, short: 1, long: 2 } as const;

const ENGLISH_FUNCTION_WORDS =
  'a an the of in on at to for from by with and or is are was were be been do does did how what when where which ' +
  'who whom why i we you he she it they me my our your us not no can could should would will has have had this ' +
  'that these those there as if about into than then so any some much many long';

const UKRAINIAN_FUNCTION_WORDS =
  'та й але або чи що щоб як яка який яке які якого якої яку яким якій яких це цей ця ці цього цієї цю той те ті того ' +
  'тієї ту на до від од для по за із зі під над при про без між через не ні так же би був була було були буде будуть є ' +
  'коли де куди звідки хто кого кому чому чого чим скільки ми ви він вона воно вони мене мені тебе тобі нас нам вас вам ' +
  'його йому її їй їх їм мій моя моє мої наш наша наше наші свій своя своє свої там тут то якщо можна треба';

/** Whole runs of hiragana between other words: particles, and the usual ends of a question. */
const JAPANESE_FUNCTION_WORDS =
  'から まで より ので のに では には とは への での です ます でした ました ですか ますか でしたか ましたか ' +
  'はいつ はいつですか はどこ はどこですか はどこにありますか はいくら はいくらですか はなぜ はなぜですか ' +
  'はだれ はだれですか はどう はどうですか について についての という といつ する した して している しました ' +
  'しますか これ それ あれ この その あの ここ そこ いつ どこ だれ なぜ なに どう どの どれ いくら ある いる あります います';

/** Words that say nothing about what a note is about. */
export const FUNCTION_WORDS: ReadonlySet<string> = new Set(
  [ENGLISH_FUNCTION_WORDS, UKRAINIAN_FUNCTION_WORDS, JAPANESE_FUNCTION_WORDS].flatMap((words) => words.split(' ')),
);

/**
 * The same for Chinese. It has no spaces, so a text is cut at these before it becomes pairs of characters. The longest
 * come first. Single characters are left out, because most also stand inside other words: 的 in 目的.
 */
export const CHINESE_FUNCTION_WORDS =
  '为什么 為什麼 什么时候 什麼時候 是什么 是什麼 怎么样 怎麼樣 怎么办 怎麼辦 有什么 有什麼 什么 什麼 怎么 怎麼 多少 哪里 哪裡 哪个 哪個 ' +
  '哪些 我们 我們 你们 你們 他们 他們 她们 她們 这个 這個 那个 那個 这些 這些 那些 可以 是否 还是 還是 因为 因為 所以 但是';

export const SEARCH_TEXT = {
  description:
    'Find blocks by their words, in any order and with other endings, also in the names of linked pages. The whole ' +
    'phrase has priority. Indexed search also considers parent blocks, page titles, tags and children. Each result has its path, ' +
    'the blocks right under it and its id. Of a very long block it shows the part with the words.',
  query: 'Two to five telling words, or an exact name, number or phrase',
  missing: (words: readonly string[]): string => `In none of these results: ${words.join(', ')}`,
} as const;
