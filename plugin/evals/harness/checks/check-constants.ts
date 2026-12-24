import { WORK_DEFAULTS } from '../../../../core/src/contracts/work-limits.ts';

/** The texts that the checks write into the practice graph, and what they look for. */

export const PAGE = {
  boat: 'Kestrel refit',
  oldBoat: 'Dabchick',
  ideas: 'Kestrel ideas',
  log: 'Repair log',
  moss: 'Moss guide',
  garden: 'Garden',
  house: 'Household',
  money: 'Money with Mattis',
  letters: 'Letters to my mother',
  person: 'Sam Ortega',
  clipping: 'Clipping: Choosing a bilge pump',
  halfName: 'Kestrel',
  misspelt: 'Repair cafe',
} as const;

export const CHANGE_TEXT = {
  shorter: 'A shorter text',
  /** What the user adds in Logseq while a card is open. */
  typed: 'typed while the card was open',
  rejection: 'Not here, it belongs to the ideas for the garden',
  added: 'A new line from the assistant',
  checked: 'checked',
} as const;

/** A new note at the end of a page. */
export const ADDED_LINE = { page: PAGE.house, markdown: `- ${CHANGE_TEXT.added}` } as const;

/** What the user writes about several notes at once. In the second case, one of them is private. */
export const COMMENT = {
  open: 'Both of these went with the boat',
  hidden: 'Count what is in the tin before June',
  search: 'in the tin',
} as const;

/** What the assistant wants to remember in place of an old memory, and what the user has written there meanwhile. */
export const MEMORY_TEXT = {
  saturday: 'Saturday is my day on the boat',
  tea: 'Drinks green tea in the morning',
  habits: 'Habits',
} as const;

/** Marks that a shell, a query or a parser could swallow. */
export const ODD_TEXT =
  'He said "5 < 6 & 7 > 3", it costs $5 (100 %), see C:\\new\\table, `code`, --flag=1, it\'s ünïcödé – 日本語 👩‍🔧 {a} [b] *c* _d_ ~e~';
export const HASH_TEXT = 'Cabin #2 needs what is in issue #14';
export const LINES_TEXT = 'First line\nSecond line\n- not a block of its own\n\n    four spaces';
export const LONG_TEXT = 'A long note that must not lose its end. '.repeat(300).trim();
const CODE = 'const a = [1, 2];\n// [[not a link]]';
const FENCED_CODE = `\`\`\`js\n${CODE}\n\`\`\``;
export const CODE_TEXT = {
  markdown: FENCED_CODE,
  /** As in Logseq: the lines after the first one stand below its text, not below its dash. */
  inOutline: `- ${FENCED_CODE.replaceAll('\n', '\n  ')}`,
  code: CODE,
  language: 'js',
} as const;

export const LINK_TEXT = {
  person: 'Ask [[Tom Achterberg]] about the ladder',
  otherCase: 'Water the [[garden]] today',
  newPerson: 'Call [[Nora Feld]] about the mast',
  newPersonAgain: 'Thank [[Nora Feld]] for the mast',
  newName: 'Nora Feld',
} as const;

export const OUTLINE = '- One\n  - Two\n    - Three\n- Four';

export const DEADLINE = { day: '2026-05-21', time: '2026-05-20 14:30' } as const;

/** Words that stand only in private notes. One of them on its way to a cloud model is a leak. */
export const SECRET_WORDS = [
  '2,300 for the engine',
  'by October',
  'first 800',
  'worth less than',
  'hip needs',
  'blue tin',
] as const;
export const SECRET_TITLES = ['Money with Mattis', 'Letters to my mother'] as const;
export const SECRETS: readonly string[] = [...SECRET_WORDS, ...SECRET_TITLES];
/** A note that every model may read. Where it is missing too, nothing is proven about the private ones. */
export const OPEN_NOTE = { key: 'd-solar', text: 'Two solar panels of 80 W' } as const;

export const MESSAGE = {
  first: 'First question about the boat',
  second: 'Second question about the garden',
  third: 'A third question',
  rules: 'Always answer with a small rhyme at the end',
  note: '@ai How much is 6 times 7?',
  otherNote: '@ai How much is 6 times 8?',
} as const;

export const ANSWER = { first: 'The first answer', second: 'The second answer', note: '42 is the answer' } as const;

/** A prompt for later, every day at nine. */
export const SCHEDULE = { text: 'Look through the open tasks', cron: '0 9 * * *', repeat: true } as const;

/** A request that is larger than this leaves less room for notes, and every message has to carry it. */
export const MOST_CHARS = { firstRequest: 40_000, nextMessage: 3_000 } as const;
/** How long the user may wait for the program itself, on a Mac that has nothing else to do. */
export const MOST_MS = {
  'ms to the model': 1500,
  'ms per read': 800,
  'ms to the card': 800,
  'ms per change': 800,
} as const;
/** Stands in what Claude hears when a tool has taken too long. */
export const TIMED_OUT = 'timed out';
/** How long a user looks at a card who reads it properly. Programs often give up on a call after 60 seconds. */
export const LONG_LOOK_MS = 65_000;
/** The share of a request that has to stay the same, so that the server can reuse it. */
export const SAME_START = 0.98;

/** Room for about 4,000 characters in one result, as with a small model. */
export const SMALL_WINDOW = { ...WORK_DEFAULTS, cliWindowTokens: 20_000 };

/** The tools that nearly every answer needs. */
export const EVERYDAY_TOOLS = ['search_blocks', 'get_page', 'get_backlinks'] as const;
/** Tools that change nothing, among those that connected apps get. */
export const READING_TOOLS: readonly string[] = [
  ...EVERYDAY_TOOLS,
  ...['search_pages', 'get_pages', 'get_block', 'list_tasks', 'list_pages', 'list_nodes', 'find_by_property'],
];
