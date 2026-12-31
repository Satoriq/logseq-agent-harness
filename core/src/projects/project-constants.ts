import {
  AGENT_INSTRUCTION_PROPERTY,
  MAX_PROJECT_INSTRUCTION_CHARACTERS,
  PROJECTS_PAGE,
} from '../contracts/projects.ts';
import type { Locality } from '../policy/privacy-policy.ts';
import { plural } from '../shared/text-format.ts';

const HIDDEN_ADVICE: Record<Locality, string> = {
  cloud:
    'Choose a local model, change the privacy of the project, or take the chat out of it with the ✕ beside its name.',
  local: 'Change the privacy of the project to use it, or take the chat out of it with the ✕ beside its name.',
};

export const PROJECT_ERROR = {
  missing: `The project of this chat is not on the page "${PROJECTS_PAGE}" any more, or its page was deleted, so nothing was sent. Choose another project, or take the chat out of it with the ✕ beside its name.`,
  /** For what the user does with a project, where nothing is sent to a model. */
  notOpen:
    'This project is not in the graph that the Orchestrator has open. Open its graph in Logseq and try again. If another Logseq has a graph with the same name, the Orchestrator may be reading that one.',
  hidden: (name: string, locality: Locality) =>
    `Your privacy settings hide the project "${name}" from ${locality} models, so nothing was sent. ${HIDDEN_ADVICE[locality]}`,
  /** For a model: hidden and missing read the same, and a hidden project's name stays out. */
  unavailable:
    "This project can't be opened. It may be deleted, or hidden from this model. The user can check it in Logseq.",
  longInstructions: (length: number) =>
    `The instructions of this project and the "${AGENT_INSTRUCTION_PROPERTY}" of each field have ${length.toLocaleString('en-US')} characters together. The limit is ${MAX_PROJECT_INSTRUCTION_CHARACTERS.toLocaleString('en-US')}, so nothing was sent. Make them shorter.`,
  unreadable: 'Could not read the project of this chat, so nothing was sent. Check that this graph is open in Logseq.',
} as const;

/** What the chat says when a project was sent without some of its blocks. */
export const PROJECT_PARTLY_HIDDEN =
  'Your privacy settings hide a part of this project, so the model got it without that part.';

/** Before the instructions that are not for one field. */
export const WHOLE_PROJECT = 'For the whole project:';

/** What a model reads in place of lines that are not there. */
export const BRIEF_TEXT = {
  newestFirst: ' (newest first)',
  nothing: '(nothing to show)',
  nothingOpen: '(nothing open)',
  otherBlocks: '## Other blocks on the page',
  written: (created: string, edited: string | null) =>
    edited === null ? `  (written ${created})` : `  (written ${created}, edited ${edited})`,
  over: (count: number) =>
    `(${count} earlier ${plural(count, 'one')} that no longer ${plural(count, 'holds', 'hold')}, not shown)`,
  reviewDue: (day: string) => `  (review was due ${day})`,
  closed: (lineCount: number) => `  (${lineCount} ${plural(lineCount, 'line')}, not shown)`,
  more: (lineCount: number) => `… ${lineCount} more ${plural(lineCount, 'line')}, not shown`,
} as const;

/** A task with one of these is not open any more. Logseq's own names, in lower case. */
export const FINISHED_STATUSES: ReadonlySet<string> = new Set(['done', 'canceled']);

/** The answer to "what did we know then?", for a model. */
export const TIMELINE_TEXT = {
  knownThen: (day: string) => `## What was known on ${day} (only what was on record by that day)`,
  knownToday: (day: string) => `## What was true on ${day}, as known today`,
  note: 'These two can differ. Say which one you mean, and name later corrections separately.',
  inForce: 'Decisions in force',
  ended: 'Ended by then',
  corrected: 'Corrected later',
  nothingKnown: '(nothing on record)',
  unconfirmed: '  (not confirmed by the user)',
  dates: (start: string, recorded: string, edited: string | null) =>
    `  (since ${start}, on record since ${recorded}${edited === null ? '' : `, edited ${edited}, so its words may be newer`})`,
  endedOn: (day: string, by: string | null) =>
    by === null ? `  (until ${day})` : `  (until ${day}, replaced by [id:${by}])`,
  correction: (wrong: string, day: string, text: string) => `[id:${wrong}] was corrected on ${day} by:\n${text}`,
} as const;
