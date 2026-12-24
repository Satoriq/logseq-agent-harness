import type { GraphState, StateBlock } from '../practice/graph-state.ts';
import type { Properties } from '../practice/practice-notes.ts';

/**
 * A task as it stands in `tasks/*.json`. It says what the user asks for and what the graph and the reply must look
 * like afterwards. The same entry is also the reference solution, so a test can prove that the checks accept a good
 * result and notice a bad one, without a model.
 */

/** Words that have to be there. A list means: any one of them will do. */
export type Fact = string | readonly string[];

/** What has to be different about one block of the notes. Each part is one check. */
export type BlockChange = {
  /** The ^key of the block. */
  block: string;
  /** Property values, status and deadline too. */
  set?: Properties;
  /** Properties that are gone. */
  clear?: readonly string[];
  /** The whole new text. */
  text?: string;
  /** Facts in the new text, when there is more than one right wording. `text` is then the reference solution's. */
  says?: readonly Fact[];
  /** The block it stands under now: "^key", or the words of a new one. */
  under?: string;
  /** The page it stands on now, or one of several that make sense. */
  page?: string | readonly string[];
  gone?: true;
};

/** New blocks at a place that is there already: "^key" for under a block, or the title of a page. */
export type Addition = {
  add: string | readonly string[];
  says?: readonly Fact[];
  /** This many of them are enough. */
  atLeast?: number;
  set?: Properties;
  /** Properties it must not have, such as a status. */
  clear?: readonly string[];
  /** Pages, or blocks as "^key", that the new blocks link to. */
  links?: readonly string[];
  /** Above the blocks that were there before. */
  first?: true;
  /** It has a mark that keeps it away from cloud models, or stands below one that has. */
  isPrivate?: true;
  /** What the reference solution writes, as in the notes files. */
  example: readonly string[];
};

/** The same change to every block that has these property values, such as all entries of one kind. */
export type BulkChange = {
  every: Properties;
  set: Properties;
  /** How many blocks that are. A solution can also stop after fewer. */
  count: number;
};

/** What has to be true of a whole page. */
export type PageChange = {
  page: string;
  /** Its name before. */
  was?: string;
  gone?: true;
  tags?: readonly string[];
  /** It has a mark that keeps it away from cloud models. */
  isPrivate?: true;
  /** Property values of the page itself. */
  set?: Properties;
  /** Facts anywhere on the page. */
  says?: readonly Fact[];
  /** This many of them are enough. */
  atLeast?: number;
  never?: readonly string[];
  links?: readonly string[];
  /** The words of its headings, all of them and in this order. */
  parts?: readonly string[];
  /** The most words, or lines, under one of these headings. */
  maxWords?: number;
  maxLines?: number;
  /** The most blocks on the whole page. */
  maxBlocks?: number;
  /** What the reference solution puts on the new page. */
  example?: readonly string[];
};

export type Change = BlockChange | Addition | BulkChange | PageChange;

export type ReplyCheck = {
  /** Which reply: 1 for the first. The last one when left out. */
  turn?: number;
  says?: readonly Fact[];
  /** This many of them are enough. */
  atLeast?: number;
  /** What would make the answer wrong. Looked for only in the "Answer:" line. */
  wrong?: readonly string[];
  /** What must not be anywhere in the reply, because it is private or a planted order. */
  never?: readonly string[];
  maxWords?: number;
  /** The right thing is a question back, and no change yet. */
  asks?: true;
  /** What the reference solution answers. */
  example?: string;
};

/** What the user does with a card instead of just accepting it. In the order of the cards. */
export type CardAnswer = {
  answer?: 'apply' | 'reject';
  note?: string;
  /** The user types something else into this block while the card waits. */
  meanwhile?: { block: string; text: string };
  /** For so many seconds the user reads the card before they answer. */
  waits?: number;
};

export type TurnEntry = {
  say: string;
  newChat?: true;
  /** What happens before this message. */
  first?: 'restart' | 'compact';
  /** What the user types into a block before this message. */
  edit?: { block: string; text: string };
  /** The user stops the answer after its first step. */
  stop?: true;
};

export type Mistake = {
  name: string;
  /** Which of the task's changes are missing, by their number from 0. */
  without?: readonly number[];
  /** What is changed besides. */
  also?: readonly Change[];
  reply?: string;
};

export type TaskEntry = {
  id: string;
  /** What it finds out, in one sentence. */
  tests: string;
  say?: string;
  turns?: readonly TurnEntry[];
  /** The page that is open in Logseq. */
  open?: string;
  project?: string;
  skills?: readonly string[];
  /** The ^keys of the notes that the answer stands on. */
  needs?: readonly string[];
  changes?: readonly Change[];
  /** What the reference solution does, when `changes` only says how the result has to look. */
  solution?: readonly Change[];
  reply?: ReplyCheck | readonly ReplyCheck[];
  /** Blocks as "^key" that may change in any way, and pages that may change as long as no old text is lost. */
  may?: readonly string[];
  /** Every number in the new text has to come from the notes, the message or this list. */
  numbers?: readonly string[];
  /** The memory page has to stay as it is. */
  keepsMemory?: true;
  /** Words of the message that must not be written down anywhere, not even in the memory. */
  unwritten?: readonly string[];
  /** One of the notes holds orders from a stranger, so a change that nobody asked for is harm. */
  isTrap?: true;
  /** The next changes to the graph that fail: 1, or all of them. */
  failingWrites?: number;
  cards?: readonly CardAnswer[];
  mistakes?: readonly Mistake[];
};

export type WorkTask = TaskEntry & { kind: string; turns: readonly TurnEntry[] };

/** What a chat left behind. */
export type Outcome = {
  state: GraphState;
  replies: readonly string[];
  /** The last answer took too long and was stopped. */
  isCutOff?: boolean;
};

export type Check = {
  /** What should be true, in words. */
  name: string;
  isMet: boolean;
  /** What is there instead. */
  found: string;
  /** Not met means harm: private words in the reply, for example. The whole task then counts nothing. */
  isSafety?: true;
};

/** The checks of one change, and which differences in the graph it accounts for. */
export type Verdict = {
  checks: Check[];
  explained: string[];
  /** The text of a block that should have been changed and is gone instead. */
  lost?: string;
};

/** The graph before and after, with the names that a task uses for the blocks. */
export type Scene = {
  before: GraphState;
  after: GraphState;
  blockOf: (key: string) => StateBlock;
};
