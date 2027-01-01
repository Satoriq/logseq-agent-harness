/** The only graphs the example notes may be written to. Never add a graph with real notes. */
export const EVAL_GRAPHS: readonly string[] = ['Demo', 'AI Sandbox'];

/** Each language has its own folder of notes, its own file of questions and its own scores. */
export const EVAL_LANGUAGES = ['english', 'ukrainian', 'chinese'] as const;
export type EvalLanguage = (typeof EVAL_LANGUAGES)[number];

/** English is searched alone, so its scores never depend on other languages. The others are searched together with it. */
export const MAIN_LANGUAGE: EvalLanguage = 'english';

/** The folder of the notes for the agent evals, where the answers are behind links. */
export const LINKED_NOTES_FOLDER = 'linked';
/** The same, with longer chains, fuller pages and more to mix up. */
export const DEEP_NOTES_FOLDER = 'deep';

/** A graph's name in the plugin API starts with this. */
export const GRAPH_NAME_PREFIX = 'logseq_db_';

/** Every example block's UUID starts with this, so no other block is ever changed or removed. */
export const EVAL_UUID_PREFIX = 'e7a1da7a';

export const DEVTOOLS_TARGETS_URL = 'http://127.0.0.1:9223/json';
export const PLUGIN_FRAME_ID = 'logseq-agent-harness_iframe';

export const TASK_TAG = 'logseq.class/Task';
export const STATUS_PROPERTY = 'logseq.property/status';
export const DELETED_AT_KEY = ':logseq.property/deleted-at';

/** What a line starts with in the note files, and the status Logseq gives it. */
export const TASK_STATUSES: ReadonlyMap<string, string> = new Map([
  ['TODO', 'Todo'],
  ['DOING', 'Doing'],
  ['DONE', 'Done'],
]);

/** Texts per embedding request, as in the plugin's own index. */
export const TEXTS_PER_JOB = 32;

/** Questions asked at the same time. Most of a question's time is waiting for Logseq. */
export const QUESTIONS_AT_ONCE = 6;

/** Decimals in the saved baselines and the report. */
export const SCORE_DECIMALS = 2;

export const EVAL_ERROR = {
  noDevtools:
    'Logseq does not answer on port 9223. Start the test copy of Logseq with --remote-debugging-port=9223, and run this outside a sandbox.',
  noPlugin: 'The Logseq AI plugin is not loaded in this Logseq.',
  noWorker: 'plugin/build has no GPU worker. Run "npm run build" in plugin/ first.',
  notSeeded: 'The example notes in this graph are missing or outdated. Run "npm run evals:seed" first.',
} as const;
