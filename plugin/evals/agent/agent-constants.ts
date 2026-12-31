import { KRAKEN_STEP } from '../../../orchestrator/src/chats/kraken/kraken-constants.ts';

/** How the agent answers: as every chat does, or after a Kraken run through the links. */
export const AGENT_MODES = ['default', 'kraken'] as const;
export type AgentMode = (typeof AGENT_MODES)[number];

export const CLAUDE_PROVIDER = 'claude';
export const DEFAULT_MODEL = 'sonnet';
/** The questions that can tell two ways of working apart. */
export const DEFAULT_SET = 'hard';

/** Chats that run at the same time. Most of a chat's time is waiting for the model. */
export const CHATS_AT_ONCE = 4;

/** Reads of the graph at the same time: as many for each chat as the Orchestrator has when it runs only one. */
export const GRAPH_READS_AT_ONCE = 8;

/** Longer than in the panel, because the chats wait for each other's reads. */
export const REQUEST_TIMEOUT_MS = 120_000;

/** From this percentage of the plan on, no new question starts: the rest is for the user. */
export const DEFAULT_PLAN_LIMIT = '90';
export const FULL_PLAN = 100;

/** How often one question can be asked in one run. */
export const MAX_REPEATS = 10;

export const TURN_TIMEOUT_MS = 900_000;

/** Added to the rules of each chat, so that a program can read the answer without another model as a judge. */
export const ANSWER_INSTRUCTIONS =
  'Finish every reply with one line that starts with "Answer:" and gives only the answer itself, in a few words. ' +
  'When the answer is a list, that line names each thing on it. ' +
  'When the notes do not say it, that line is "Answer: unknown".';

/** Reads that go along the links of the graph. The others find notes by their text. */
export const LINK_TOOLS: ReadonlySet<string> = new Set([
  'get_backlinks',
  'get_page',
  'get_pages',
  'get_block',
  'list_nodes',
  'query_graph',
  'show_graph_tree',
]);

/** The Orchestrator's name for the notes that the panel found and sent with the question. */
export const FOUND_WITH_QUESTION = 'rag_context';

/** In the Orchestrator's record next to the reads, but nothing the model asked for by itself. */
export const NOT_READS: ReadonlySet<string> = new Set([FOUND_WITH_QUESTION, KRAKEN_STEP]);

export const AGENT_TEXT = {
  stopped: 'Stopped, so that some of the plan is left for you. Go on later with --continue.',
} as const;

export const AGENT_ERROR = {
  noQuestion: 'No question has this kind or id.',
  noSavedRuns: 'There are no saved answers of this model yet. Run the evals without --report first.',
  noStart: 'The second Orchestrator did not start.',
  tooLong: 'no answer within 15 minutes',
  krakenFailed: 'Kraken did not finish',
  unknown: 'the turn failed',
  notComplete: 'Not saved as a baseline: some questions have no answer yet. Go on with --continue --save.',
  planLimit: '--plan-limit is a percentage from 1 to 100',
  repeat: '--repeat is a number from 1 to 10',
  model: '--model is not a model name',
  effort: '--effort is not a known level',
  partBaseline: 'A baseline needs every question in both modes.',
} as const;
