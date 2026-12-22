import { MAX_PROJECT_INSTRUCTION_CHARACTERS, PROJECT_HEADING, PROJECTS_PAGE } from '../contracts/projects.ts';
import type { Locality } from '../policy/privacy-policy.ts';
import { plural } from '../shared/text-format.ts';

const HIDDEN_ADVICE: Record<Locality, string> = {
  cloud: 'Choose a local model, change the privacy of the project, or choose "No project".',
  local: 'Change the privacy of the project to use it, or choose "No project".',
};

export const PROJECT_ERROR = {
  missing: `The project of this chat is not on the page "${PROJECTS_PAGE}" any more, or its page was deleted, so nothing was sent. Choose another project or "No project".`,
  hidden: (name: string, locality: Locality) =>
    `Your privacy settings hide the project "${name}" from ${locality} models, so nothing was sent. ${HIDDEN_ADVICE[locality]}`,
  /** For a model: hidden and missing read the same, and a hidden project's name stays out. */
  unavailable:
    "This project can't be opened. It may be deleted, or hidden from this model. The user can check it in Logseq.",
  longInstructions: (length: number) =>
    `"${PROJECT_HEADING.instructions}" has ${length.toLocaleString('en-US')} characters. The limit is ${MAX_PROJECT_INSTRUCTION_CHARACTERS.toLocaleString('en-US')}, so nothing was sent. Make it shorter.`,
  unreadable: 'Could not read the project of this chat, so nothing was sent. Check that this graph is open in Logseq.',
} as const;

/** What the chat says when a project was sent without some of its blocks. */
export const PROJECT_PARTLY_HIDDEN =
  'Your privacy settings hide a part of this project, so the model got it without that part.';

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
