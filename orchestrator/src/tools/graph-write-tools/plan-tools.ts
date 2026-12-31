import { compareByOrder } from '../../../../core/src/graph/block-order.ts';
import { PROJECT_HEADING } from '../../../../core/src/contracts/projects.ts';
import { inertGraphText } from '../../../../core/src/shared/inert-text.ts';
import { toJournalDay } from '../../../../core/src/shared/journal-day.ts';
import { omitUndefined } from '../../../../core/src/shared/objects.ts';
import { plural } from '../../../../core/src/shared/text-format.ts';
import { objectInput } from '../../../../core/src/tools/input-schema.ts';
import type { GNode } from '../../graph/graph-entities/index.ts';
import { STATUS_IDENT, TASK_CLASS_IDENT } from '../../graph/graph-idents.ts';
import { oneLine, tagsEdn } from '../graph-write-text.ts';
import { argString, ToolInputError } from '../tool-contracts/index.ts';
import type { ToolDef } from '../tool-contracts/index.ts';
import type { ApprovalFlow, WriteCall } from './approval-flow.ts';
import { additionUndo, uuidOf } from './change-undo.ts';
import type { Undo } from './change-undo.ts';
import { BlockEditPlanner } from './block-edit.ts';
import type { BlockEdit } from './block-edit.ts';
import { accessOptions, targetWithAccess } from './graph-tags.ts';
import { WRITE_CARD_TITLE } from './graph-write-tools-constants.ts';
import { defaultPlace, readDestination, resolveInsertPlace } from './insert-place.ts';
import type { InsertPlace } from './insert-place.ts';
import { insertOutline } from './outline-insert.ts';
import { addsToProject } from './project-audience.ts';
import type { Applied, ApplyOpts, Prepared } from './types.ts';
import type { NoteEntry } from './visible-notes.ts';
import { makeTasks } from './task-status.ts';
import { applyEdits } from './update-blocks.ts';
import { refuseLooseningTags, textWarnings } from './written-content.ts';
import { namesArg, textArg, WRITE_ARG } from './write-args.ts';

/** Plans as Logseq tasks: the plan is a task, and its steps are tasks under it. */

const START_PLAN = 'start_plan';
const UPDATE_PLAN = 'update_plan';
const MAX_STEPS = 30;
const MAX_STEP_CHARS = 500;
const MAX_NOTE_CHARS = 500;

/** The words a model uses, and the names that Logseq gives them. */
const STEP_STATUS: ReadonlyMap<string, string> = new Map([
  ['todo', 'Todo'],
  ['doing', 'Doing'],
  ['in-review', 'In Review'],
  ['done', 'Done'],
  ['canceled', 'Canceled'],
]);
const CANCELED = 'Canceled';

const START_SCHEMA: ToolDef['inputSchema'] = objectInput(
  {
    title: textArg('The goal, e.g. "Prepare the trip to Lviv"'),
    steps: { ...namesArg('One line for each step, in the order of the work'), minItems: 1, maxItems: MAX_STEPS },
    page: WRITE_ARG.page,
    parent_uuid: WRITE_ARG.parentUuid,
  },
  ['title', 'steps'],
);

const STEP_UPDATE_SCHEMA = objectInput(
  {
    uuid: textArg('Id of the step, or of the plan itself, from start_plan'),
    status: { type: 'string', enum: [...STEP_STATUS.keys()], description: 'How far it is now' },
    note: textArg('One short line on the result, or on what is missing'),
  },
  ['uuid', 'status'],
);

const UPDATE_SCHEMA: ToolDef['inputSchema'] = objectInput(
  {
    steps: {
      type: 'array',
      description: 'Only what has changed',
      minItems: 1,
      maxItems: MAX_STEPS,
      items: STEP_UPDATE_SCHEMA,
    },
  },
  ['steps'],
);

type NewPlan = { title: string; steps: string[]; place: InsertPlace; keepsLocal: boolean };

function readLine(value: unknown, name: string): string {
  const line = typeof value === 'string' ? oneLine(value) : '';

  if (line === '' || line.length > MAX_STEP_CHARS) {
    throw new ToolInputError(`${name} must be one line of 1 to ${MAX_STEP_CHARS} characters`);
  }

  return line;
}

function readList(value: unknown): unknown[] {
  if (Array.isArray(value) && value.length > 0 && value.length <= MAX_STEPS) return value;

  throw new ToolInputError(`"steps" must be a list of 1 to ${MAX_STEPS}`);
}

function today(): number {
  const now = new Date();
  return toJournalDay({ year: now.getFullYear(), month: now.getMonth() + 1, day: now.getDate() });
}

/** Under "Tasks" of the chat's project, else in today's journal. */
async function planPlace(call: WriteCall): Promise<InsertPlace> {
  const { toolArguments, notes } = call;
  const position = 'last-child';
  const projectPlace = await defaultPlace(call, PROJECT_HEADING.tasks);
  if (projectPlace) return projectPlace;

  if (toolArguments.page === undefined && toolArguments.parent_uuid === undefined) {
    const journal = await notes.reader.journalByDay(today());
    if (journal) return resolveInsertPlace(call, { page: journal.title, position });
  }

  return resolveInsertPlace(call, { ...readDestination(toolArguments, 'give'), position });
}

async function writePlan(call: WriteCall, { title, steps, place, keepsLocal }: NewPlan): Promise<GNode[]> {
  const { writer, notes } = call;
  const target = (await place.finalOptions?.(writer)) ?? place.options;
  const outline = [`- ${title}`, ...steps.map((step) => `  - ${step}`)].join('\n');
  const uuids = await insertOutline(call, outline, {
    pos: 'last-child',
    ...target,
    ...(place.aiTagTitle ? { 'update-tags': tagsEdn([place.aiTagTitle]) } : {}),
    ...(keepsLocal ? await accessOptions(call) : {}),
  });
  const added = await notes.reader.byUuids(uuids);
  const ids = new Set(added.map(({ id }) => id));
  const plan = added.find(({ parentId }) => parentId === null || !ids.has(parentId));
  if (!plan) throw new Error('the plan could not be added');

  return [plan, ...added.filter((node) => node !== plan).toSorted(compareByOrder)];
}

async function applyPlan(call: WriteCall, newPlan: NewPlan): Promise<Applied> {
  const blocks = await writePlan(call, newPlan);
  const [plan, ...steps] = blocks as [GNode, ...GNode[]];
  await makeTasks(call, [
    { uuid: uuidOf(plan), status: 'Doing' },
    ...steps.map((step) => ({ uuid: uuidOf(step), status: 'Todo' })),
  ]);
  const uuids = blocks.map(uuidOf);
  const list = steps.map((step) => `- ${step.title} [id:${uuidOf(step)}]`).join('\n');
  return {
    summary: `started the plan [id:${uuidOf(plan)}] with ${steps.length} ${plural(steps.length, 'step')}:\n${list}`,
    short: `added ${steps.length} ${plural(steps.length, 'step')}`,
    targetUuids: [...newPlan.place.targetUuids, ...uuids],
    created: uuids,
    ...omitUndefined({ undo: await additionUndo(call, uuids) }),
  };
}

async function preparePlan(call: WriteCall): Promise<Prepared> {
  const { toolArguments, notes } = call;
  const title = readLine(toolArguments.title, '"title"');
  const steps = readList(toolArguments.steps).map((step) => readLine(step, 'each step'));
  const text = [title, ...steps].join('\n');
  refuseLooseningTags(notes.policy, text);
  const warnings = await textWarnings(notes, text);
  const place = await planPlace(call);
  const keepsLocal = await addsToProject(call, place);
  return {
    approval: {
      tool: START_PLAN,
      title: WRITE_CARD_TITLE.startPlan,
      target: keepsLocal ? targetWithAccess(call, place.target) : place.target,
      body: { kind: 'blocks', text: [`- ${title}`, ...steps.map((step) => `  - ${step}`)].join('\n') },
      warnings,
    },
    targetUuids: place.targetUuids,
    isKeptLocal: keepsLocal,
    apply: () => applyPlan(call, { title, steps, place, keepsLocal }),
  };
}

type StepUpdate = { uuid: string; status: string; note: string | undefined };
type PlannedUpdate = StepUpdate & { edit: BlockEdit | undefined; step: GNode };

function readUpdate(value: unknown): StepUpdate {
  if (value === null || typeof value !== 'object') throw new ToolInputError('each step needs "uuid" and "status"');

  const input = value as Record<string, unknown>;
  const status = STEP_STATUS.get(argString(input, 'status', { required: true, max: 30 }).toLowerCase());
  if (!status) throw new ToolInputError(`"status" must be one of ${[...STEP_STATUS.keys()].join(', ')}`);

  const note = argString(input, 'note', { required: false, max: MAX_NOTE_CHARS });
  return {
    uuid: argString(input, 'uuid', { required: true, max: 64 }).toLowerCase(),
    status,
    // Nobody reads it before it is written, so it stays plain words: no links, tags or properties.
    note: note === undefined ? undefined : oneLine(inertGraphText(note)) || undefined,
  };
}

/** The user's task that this chat is doing as a job. */
function jobTaskOf({ writer, toolContext: { chatId } }: WriteCall): string | undefined {
  return chatId === undefined ? undefined : writer.dependencies.jobTasks?.get(chatId);
}

function isBelow({ chain }: NoteEntry, uuid: string | undefined): boolean {
  return uuid !== undefined && chain.some((node) => node.uuid?.toLowerCase() === uuid);
}

/**
 * Tasks that this chat's AI added after your approval, and the subtasks of the job that this chat is doing.
 * Every other task goes through update_blocks.
 */
async function requireOwnTasks(call: WriteCall, entries: readonly NoteEntry[]): Promise<void> {
  const { chatId } = call.toolContext;
  const own = chatId === undefined ? undefined : await call.writer.dependencies.own?.list(chatId);

  for (const entry of entries) {
    const { node: task } = entry;
    const isTask = task.tags.some(({ ident }) => ident === TASK_CLASS_IDENT) || task.status !== null;

    if (!isTask || !(own?.has(uuidOf(task)) || isBelow(entry, jobTaskOf(call)))) {
      throw new ToolInputError(`${uuidOf(task)} is not a step of a plan from this chat. Use update_blocks for it.`);
    }

    if (task.status === CANCELED) {
      throw new ToolInputError(
        `"${task.title}" is canceled, so leave it. Ask the user if you think it is still needed.`,
      );
    }
  }
}

/** The task of a job gets its own status from the Orchestrator, so it is left out. */
function readUpdates(call: WriteCall): StepUpdate[] {
  const updates = readList(call.toolArguments.steps).map(readUpdate);
  const steps = updates.filter(({ uuid }) => uuid !== jobTaskOf(call));
  if (steps.length > 0) return steps;

  throw new ToolInputError('The task of this job gets its status when you finish. Update only the subtasks.');
}

async function planUpdates(call: WriteCall): Promise<PlannedUpdate[]> {
  const { notes } = call;
  const updates = readUpdates(call);

  if (new Set(updates.map(({ uuid }) => uuid)).size !== updates.length) {
    throw new ToolInputError('give each step once');
  }

  const entries = await notes.blocks(updates.map(({ uuid }) => uuid));
  await requireOwnTasks(call, entries);
  const steps = entries.map(({ node }) => node);

  const changed = updates.filter(({ status }, index) => steps[index]?.status !== status);
  const planner = new BlockEditPlanner(call, await notes.reader.properties());
  // By its exact name: a plugin or the user can have a property "status" of their own.
  const edits = await planner.planAll(
    changed.map(({ uuid, status }) => ({ uuid, set_properties: { [STATUS_IDENT]: status } })),
  );
  return updates.map((update, index) => ({
    ...update,
    step: steps[index] as GNode,
    edit: edits.find(({ node }) => uuidOf(node) === update.uuid),
  }));
}

async function addNotes(call: WriteCall, updates: readonly StepUpdate[]): Promise<string[]> {
  const { writer } = call;
  const access = await accessOptions(call);
  const added: string[] = [];

  for (const { uuid, note } of updates) {
    if (note === undefined) continue;

    const options = { 'target-uuid': uuid, pos: 'last-child', content: note, ...access };
    added.push(...(await writer.resultUuids(await writer.apply(['upsert', 'block'], options))));
  }

  return added;
}

function undoBoth(first: Undo | undefined, second: Undo | undefined): Undo | undefined {
  if (!first || !second) return first ?? second;

  return async () => {
    await first();
    await second();
  };
}

function countStatuses(updates: readonly StepUpdate[]): string {
  return [...STEP_STATUS.values()]
    .map((status) => ({ status, count: updates.filter((update) => update.status === status).length }))
    .filter(({ count }) => count > 0)
    .map(({ status, count }) => `${count} ${status}`)
    .join(', ');
}

async function applyUpdates(
  call: WriteCall,
  updates: readonly PlannedUpdate[],
  applyOptions: ApplyOpts,
): Promise<Applied> {
  const edits = updates.flatMap(({ edit }) => edit ?? []);
  const edited = edits.length > 0 ? await applyEdits(call, edits, applyOptions) : undefined;
  const created = await addNotes(call, updates);
  const notesUndo = await additionUndo(call, created);
  const canUndo = (created.length === 0 || notesUndo) && (edits.length === 0 || edited?.undo);
  return {
    summary: `updated the plan: ${countStatuses(updates)}`,
    short: countStatuses(updates),
    targetUuids: updates.map(({ uuid }) => uuid),
    created,
    ...(canUndo ? omitUndefined({ undo: undoBoth(notesUndo, edited?.undo) }) : {}),
  };
}

async function prepareUpdate(call: WriteCall): Promise<Prepared> {
  const updates = await planUpdates(call);

  if (updates.every(({ edit, note }) => !edit && note === undefined)) {
    throw new ToolInputError('These steps have that status already.');
  }

  const lines = updates.flatMap(({ step, status, note }) => [
    `- [${status}] ${step.title}`,
    ...(note === undefined ? [] : [`  - ${note}`]),
  ]);
  const targetUuids = updates.map(({ uuid }) => uuid);
  return {
    approval: {
      tool: UPDATE_PLAN,
      title: WRITE_CARD_TITLE.updatePlan(countStatuses(updates)),
      target: 'tasks from this chat',
      body: { kind: 'blocks', text: lines.join('\n') },
      warnings: [],
    },
    // You approved these steps, and this only says how far they are. A connected app follows its Edit setting.
    isSilent: call.toolContext.client === undefined,
    appCategory: 'edit',
    targetUuids,
    ownTargets: targetUuids,
    apply: (applyOptions) => applyUpdates(call, updates, applyOptions),
  };
}

export function startPlanTool(approvals: ApprovalFlow): ToolDef {
  return {
    name: START_PLAN,
    kind: 'write',
    description:
      "Write a plan into the user's notes as tasks: one for the goal, and one under it for each step. Use it for work " +
      `with several steps, or when the user asks for a plan. Without a place it goes under "${PROJECT_HEADING.tasks}" of ` +
      `the project, or else into today's journal. The user approves the plan once; ${UPDATE_PLAN} then keeps it current.`,
    inputSchema: START_SCHEMA,
    label: () => 'proposing a plan',
    run: approvals.runner(START_PLAN, preparePlan),
  };
}

export function updatePlanTool(approvals: ApprovalFlow): ToolDef {
  return {
    name: UPDATE_PLAN,
    kind: 'write',
    description:
      'Show how far the work is, on tasks that you added in this chat or on the subtasks of the job you are doing. Set a ' +
      'step to doing when you start it, to done right after it is finished, with a note on the result, to in-review when ' +
      'the user has to look at it or decide, and to canceled when it is no longer needed. Set the plan itself to done at ' +
      'the end. The user sees each update and can take it back.',
    inputSchema: UPDATE_SCHEMA,
    label: () => 'updating the plan',
    run: approvals.runner(UPDATE_PLAN, prepareUpdate),
  };
}
