import { objectInput } from '../../../../core/src/tools/input-schema.ts';
import { PROJECT_HEADING } from '../../../../core/src/contracts/projects.ts';
import { omitUndefined } from '../../../../core/src/shared/objects.ts';
import { STATUS_IDENT } from '../../graph/graph-idents.ts';
import { statusToken } from './block-edit.ts';
import { tagsEdn } from '../graph-write-text.ts';
import { resultIds } from '../cli-result-utils.ts';
import { argString, ToolInputError } from '../tool-contracts/index.ts';
import type { ToolDef } from '../tool-contracts/index.ts';
import type { ApprovalFlow, WriteCall } from './approval-flow.ts';
import { additionUndo } from './change-undo.ts';
import { accessOptions, targetWithAccess } from './graph-tags.ts';
import { LINE_BREAK_WITH_PADDING, WRITE_CARD_TITLE } from './graph-write-tools-constants.ts';
import { defaultPlace, readDestination, readPosition, resolveInsertPlace } from './insert-place.ts';
import type { InsertPlace, InsertPosition } from './insert-place.ts';
import { addsToProject } from './project-audience.ts';
import type { Applied, Prepared } from './types.ts';
import { refuseLooseningTags, textWarnings } from './written-content.ts';
import { textArg, WRITE_ARG } from './write-args.ts';

const TOOL_NAME = 'create_task';
const STATUS_NAME = /^[a-z-]+$/;

const INPUT_SCHEMA: ToolDef['inputSchema'] = objectInput(
  {
    content: textArg('What to do, in one line'),
    page: WRITE_ARG.page,
    parent_uuid: WRITE_ARG.parentUuid,
    position: WRITE_ARG.position,
    status: textArg('todo (default), backlog, doing, in-review, done or canceled'),
  },
  ['content'],
);

type NewTask = {
  content: string;
  status: string;
  place: InsertPlace;
  position: InsertPosition;
  keepsLocal: boolean;
};

/** The CLI can create a task only on a page. Position or mark a block first, then set native Status by UUID. */
async function writeTask(
  call: WriteCall,
  { content, status, place, position, keepsLocal }: NewTask,
): Promise<number[]> {
  const { writer } = call;
  const pos = position === 'after' ? 'sibling' : position;
  const options = (await place.finalOptions?.(writer)) ?? place.options;
  const access = keepsLocal ? await accessOptions(call) : {};

  if ('target-page' in options && position === 'last-child' && Object.keys(access).length === 0) {
    return resultIds((await writer.apply(['upsert', 'task'], { content, status, ...options })).json);
  }

  const block = await writer.apply(['upsert', 'block'], { content, ...options, pos, ...access });
  const [uuid] = await writer.resultUuids(block);
  if (!uuid) throw new Error('the task could not be added');

  await writer.apply(['upsert', 'task'], { uuid, status }, 'added as a block, but making it a task failed: ');
  return resultIds(block.json);
}

async function applyTask(call: WriteCall, task: NewTask): Promise<Applied> {
  const { writer } = call;
  const { place } = task;
  const ids = await writeTask(call, task);

  // `upsert task` has no --update-tags, so tag the new task in a second, equally approved step.
  if (place.aiTagTitle) {
    for (const id of ids) {
      await writer.apply(
        ['upsert', 'block'],
        { id: String(id), 'update-tags': tagsEdn([place.aiTagTitle]) },
        'task created, but tagging it failed: ',
      );
    }
  }

  const uuids = await writer.uuidsOf(ids);
  return {
    summary: `created task${uuids.length ? ` [id:${uuids[0]}]` : ''}`,
    short: 'created a task',
    targetUuids: [...place.targetUuids, ...uuids],
    created: uuids,
    ...omitUndefined({ undo: await additionUndo(call, uuids) }),
  };
}

async function prepareTask(call: WriteCall): Promise<Prepared> {
  const { toolArguments, notes } = call;
  const content = argString(toolArguments, 'content', { required: true, max: 5000 })
    .replace(LINE_BREAK_WITH_PADDING, ' ')
    .trim();
  const status = (argString(toolArguments, 'status', { required: false, max: 30 }) ?? 'todo').toLowerCase();
  if (!STATUS_NAME.test(status)) throw new ToolInputError('"status" must be a word like todo');

  // Validate before inserting anything so an unknown status cannot leave a plain block behind.
  const choices = (await notes.reader.properties()).get(STATUS_IDENT)?.choices;

  if (choices?.length && !choices.some(({ title }) => statusToken(title) === status)) {
    throw new ToolInputError('Choose an existing Logseq task status.');
  }

  refuseLooseningTags(notes.policy, content);
  const warnings = await textWarnings(notes, content);
  const position = readPosition(toolArguments, toolArguments.parent_uuid !== undefined);
  const place =
    (await defaultPlace(call, PROJECT_HEADING.tasks)) ??
    (await resolveInsertPlace(call, { ...readDestination(toolArguments, 'give'), position }));
  const keepsLocal = await addsToProject(call, place);

  return {
    approval: {
      tool: TOOL_NAME,
      title: WRITE_CARD_TITLE.addTask,
      target: keepsLocal ? targetWithAccess(call, place.target) : place.target,
      body: { kind: 'text', text: `[${status}] ${content}` },
      warnings,
    },
    targetUuids: place.targetUuids,
    isKeptLocal: keepsLocal,
    apply: () => applyTask(call, { content, status, place, position, keepsLocal }),
  };
}

export function createTaskTool(approvals: ApprovalFlow): ToolDef {
  return {
    name: TOOL_NAME,
    kind: 'write',
    description:
      `Add a task to a page or under a block. In a project, leave the place out to add it under "${PROJECT_HEADING.tasks}". ` +
      'A deadline, a scheduled day or a priority is set afterwards with update_blocks.',
    inputSchema: INPUT_SCHEMA,
    label: () => 'proposing a task',
    run: approvals.runner(TOOL_NAME, prepareTask),
  };
}
