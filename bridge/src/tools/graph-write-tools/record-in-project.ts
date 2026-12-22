import { PROJECT_HEADING } from '../../../../core/src/contracts/projects.ts';
import { chainOf, formatJournalDay, isPage } from '../../../../core/src/graph/graph-entities.ts';
import { today } from '../../../../core/src/projects/project-entries.ts';
import { readDay, readFact, RECORD_LABEL } from '../../../../core/src/projects/project-records.ts';
import type { Day, RecordFact } from '../../../../core/src/projects/project-records.ts';
import { objectInput } from '../../../../core/src/tools/input-schema.ts';
import { normalizeOutline, oneLine } from '../graph-write-text.ts';
import { argString, ToolInputError } from '../tool-contracts/index.ts';
import type { ToolDef } from '../tool-contracts/index.ts';
import type { ApprovalFlow, WriteCall } from './approval-flow.ts';
import { WRITE_CARD_TITLE } from './graph-write-tools-constants.ts';
import { headingPlace, resolveInsertPlace } from './insert-place.ts';
import type { InsertPlace, InsertPosition } from './insert-place.ts';
import { prepareOutlineInsert } from './outline-insert.ts';
import type { ProjectHeading } from './project-place.ts';
import type { Prepared } from './types.ts';
import type { NoteEntry } from './visible-notes.ts';
import { checkContent, refuseLooseningTags } from './written-content.ts';

export const RECORD_TOOL = 'record_in_project';
const MAX_TEXT_CHARS = 2000;
const MAX_UUID_CHARS = 64;
const NOT_CONFIRMED = `${RECORD_LABEL.confirmed}: no`;
/** Written by the import on a meeting or document. */
const DATE_LINE = /^Date:\s*(.+)$/iu;

type RecordKind = { heading: ProjectHeading; title: string; position: InsertPosition };

const RECORD_KINDS: Record<string, RecordKind> = {
  decision: { heading: PROJECT_HEADING.decisions, title: WRITE_CARD_TITLE.saveDecision, position: 'first-child' },
  state: { heading: PROJECT_HEADING.currentState, title: WRITE_CARD_TITLE.saveState, position: 'first-child' },
  question: { heading: PROJECT_HEADING.openQuestions, title: WRITE_CARD_TITLE.saveQuestion, position: 'last-child' },
  experiment: { heading: PROJECT_HEADING.experiments, title: WRITE_CARD_TITLE.saveExperiment, position: 'last-child' },
  problem: { heading: PROJECT_HEADING.problems, title: WRITE_CARD_TITLE.saveProblem, position: 'last-child' },
  idea: { heading: PROJECT_HEADING.ideas, title: WRITE_CARD_TITLE.saveIdea, position: 'last-child' },
};
/** Goes under the question or experiment it answers. */
const RESULT = { kind: 'result', title: WRITE_CARD_TITLE.saveResult } as const;
const KIND_NAMES = [...Object.keys(RECORD_KINDS), RESULT.kind];

/** The arguments that hold words, days and links to blocks, and the fact each one becomes. */
const TEXT_FACTS: [string, RecordFact][] = [
  ['why', 'why'],
  ['assumes', 'assumes'],
  ['rejected', 'rejected'],
  ['applies_to', 'appliesTo'],
];
const DAY_FACTS: [string, RecordFact][] = [
  ['decided', 'decided'],
  ['from', 'from'],
  ['until', 'until'],
  ['review', 'review'],
];
const LINK_FACTS: [string, RecordFact][] = [
  ['source', 'source'],
  ['replaces', 'replaces'],
  ['corrects', 'corrects'],
];

const uuidInput = (description: string): Record<string, string> => ({ type: 'string', description });
const INPUT_SCHEMA: ToolDef['inputSchema'] = objectInput(
  {
    kind: { type: 'string', enum: KIND_NAMES },
    text: { type: 'string', description: 'One short sentence' },
    why: { type: 'string' },
    assumes: { type: 'string', description: 'What must stay true for it to hold' },
    rejected: { type: 'string', description: 'What was not chosen, and why' },
    applies_to: { type: 'string', description: 'Only if it covers less than the whole project' },
    decided: { type: 'string', description: 'YYYY-MM-DD, if it was decided on another day than today' },
    from: { type: 'string', description: 'YYYY-MM-DD, the day it starts to hold' },
    until: { type: 'string', description: 'YYYY-MM-DD, its last day' },
    review: { type: 'string', description: 'YYYY-MM-DD, when to look at it again' },
    source: uuidInput('Block uuid of the note or meeting line it comes from'),
    replaces: uuidInput('Block uuid of the record that was right and is now over'),
    corrects: uuidInput('Block uuid of the record that was wrong'),
    about: uuidInput('For a result: block uuid of the question or experiment'),
    project: { type: 'string', description: 'Name of the project, if this chat or connection has none' },
  },
  ['kind', 'text'],
);

function readText(args: WriteCall['toolArguments'], name: string): string | null {
  const text = argString(args, name, { required: false, max: MAX_TEXT_CHARS });
  const line = oneLine(text ?? '');
  return line === '' ? null : line;
}

function dayOf(args: WriteCall['toolArguments'], name: string): Day | null {
  const text = readText(args, name);
  if (text === null) return null;

  const day = readDay(text);
  if (day === null) throw new ToolInputError(`"${name}" must be a day, such as 2026-04-01`);

  return day;
}

/** The day of the journal or meeting that a record quotes: from then on it was known. A hidden day stays hidden. */
async function sourceDay({ notes }: WriteCall, { node, chain }: NoteEntry): Promise<Day | null> {
  const page = chain.at(-1);
  if (page && page.journalDay !== null) return notes.canSee(page) ? formatJournalDay(page.journalDay) : null;

  const top = [node, ...chain].findLast((entry) => !isPage(entry));
  if (!top) return null;

  const details = await notes.reader.childBlocks([top.id]);

  for (const detail of details) {
    const day = readDay(DATE_LINE.exec(detail.title.trim())?.[1] ?? '');
    if (day !== null && notes.canSee(detail, chainOf(detail))) return day;
  }

  return null;
}

/** The lines under a record. Every linked block has to be one that this caller can open. */
async function factLines(call: WriteCall): Promise<string[]> {
  const { toolArguments, notes } = call;
  const line = (fact: RecordFact, value: string | null): string[] =>
    value === null ? [] : [`${RECORD_LABEL[fact]}: ${value}`];
  const lines = [
    ...TEXT_FACTS.flatMap(([name, fact]) => line(fact, readText(toolArguments, name))),
    ...DAY_FACTS.flatMap(([name, fact]) => line(fact, dayOf(toolArguments, name))),
  ];

  for (const [name, fact] of LINK_FACTS) {
    const uuid = argString(toolArguments, name, { required: false, max: MAX_UUID_CHARS });
    if (uuid === undefined) continue;

    const entry = await notes.block(uuid);
    lines.push(...line(fact, `[[${uuid.toLowerCase()}]]`));
    if (fact !== 'source') continue;

    const day = await sourceDay(call, entry);
    if (day !== null && day < today()) lines.push(...line('recorded', day));
  }

  return lines;
}

function kindOf(name: string): RecordKind {
  const kind = Object.hasOwn(RECORD_KINDS, name) ? RECORD_KINDS[name] : undefined;
  if (!kind) throw new ToolInputError(`"kind" must be one of: ${KIND_NAMES.join(', ')}`);

  return kind;
}

/** The text of a record is one sentence. "Confirmed: no" in it could not be told from the real line. */
function recordText(args: WriteCall['toolArguments']): string {
  const text = oneLine(argString(args, 'text', { required: true, max: MAX_TEXT_CHARS }));
  if (text === '') throw new ToolInputError('"text" is empty');

  return readFact(text) ? `“${text}”` : text;
}

async function prepareResult(call: WriteCall, text: string): Promise<Prepared> {
  const parentUuid = argString(call.toolArguments, 'about', { required: true, max: MAX_UUID_CHARS });
  const position = 'last-child';
  const place = await resolveInsertPlace(call, { parentUuid, position });
  const markdown = [`- ${RECORD_LABEL.result}: ${text}`, ...(await factLines(call)).map((line) => `  - ${line}`)];
  return prepareRecord(call, { title: RESULT.title, place, position, lines: markdown });
}

type RecordPlan = { title: string; place: InsertPlace; position: InsertPosition; lines: readonly string[] };

async function prepareRecord(call: WriteCall, { title, place, position, lines }: RecordPlan): Promise<Prepared> {
  const { markdown, blocks } = normalizeOutline(lines.join('\n'));
  refuseLooseningTags(call.notes.policy, markdown);
  return prepareOutlineInsert(call, {
    ...{ toolName: RECORD_TOOL, title, place, position, markdown, blocks },
    warnings: await checkContent(call.notes, markdown),
    unreviewedMarkdown: `${markdown}\n  - ${NOT_CONFIRMED}`,
    keepsLocal: true,
  });
}

/** Also for a suggestion that the user accepted outside a chat. */
export async function prepareProjectRecord(call: WriteCall): Promise<Prepared> {
  const { toolArguments } = call;
  const name = argString(toolArguments, 'kind', { required: true, max: MAX_UUID_CHARS });
  const text = recordText(toolArguments);
  if (name === RESULT.kind) return prepareResult(call, text);

  const kind = kindOf(name);
  const { title, position } = kind;
  const place = await headingPlace(call, kind.heading);
  const lines = [`- ${text}`, ...(await factLines(call)).map((line) => `  - ${line}`)];
  const prepared = await prepareRecord(call, { title, place, position, lines });
  // A new state takes the place of the old one, so for a connected app it counts as an edit.
  return name === 'state' ? { ...prepared, appCategory: 'edit' } : prepared;
}

export function recordInProjectTool(approvals: ApprovalFlow): ToolDef {
  return {
    name: RECORD_TOOL,
    kind: 'write',
    description:
      "Propose saving a decision, new state, open question, experiment, problem, idea or result on the page of the user's project. " +
      'Give only facts you know: never guess a date or a reason. Use "replaces" when the user changed their mind and "corrects" when the old record was wrong. ' +
      'A wish for one draft or one answer is not a decision of the project. The user must approve it.',
    inputSchema: INPUT_SCHEMA,
    label: () => 'proposing a record for the project',
    run: approvals.runner(RECORD_TOOL, prepareProjectRecord),
  };
}
