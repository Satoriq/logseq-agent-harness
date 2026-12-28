import { PROJECT_HEADING } from '../../../../core/src/contracts/projects.ts';
import { objectInput } from '../../../../core/src/tools/input-schema.ts';
import { displayText, plural } from '../../../../core/src/shared/text-format.ts';
import { MAX_QUOTED_TEXT_CHARS } from '../../../../core/src/shared/text-limits.ts';
import { MAX_OUTLINE_CHARACTERS, normalizeOutline } from '../graph-write-text.ts';
import { argString } from '../tool-contracts/index.ts';
import type { ToolDef } from '../tool-contracts/index.ts';
import type { ApprovalFlow, WriteCall } from './approval-flow.ts';
import { defaultPlace, readDestination, readPosition, resolveInsertPlace } from './insert-place.ts';
import { prepareOutlineInsert } from './outline-insert.ts';
import { addsToProject } from './project-audience.ts';
import type { Prepared } from './types.ts';
import { textArg, WRITE_ARG } from './write-args.ts';
import { checkContent, refuseLooseningTags } from './written-content.ts';

const TOOL_NAME = 'insert_blocks';

const INPUT_SCHEMA: ToolDef['inputSchema'] = objectInput(
  {
    page: WRITE_ARG.page,
    parent_uuid: WRITE_ARG.parentUuid,
    position: WRITE_ARG.position,
    markdown: textArg('An outline: one "- " line for each block, with two more spaces for each level under it'),
  },
  ['markdown'],
);

async function prepareInsert(call: WriteCall): Promise<Prepared> {
  const { toolArguments, notes } = call;
  const homePlace = await defaultPlace(call, PROJECT_HEADING.notes);
  const position = readPosition(toolArguments, toolArguments.parent_uuid !== undefined);
  const outline = argString(toolArguments, 'markdown', { required: true, max: MAX_OUTLINE_CHARACTERS });
  const { markdown, blocks } = normalizeOutline(outline);
  refuseLooseningTags(notes.policy, markdown);
  const place = homePlace ?? (await resolveInsertPlace(call, { ...readDestination(toolArguments, 'give'), position }));
  return prepareOutlineInsert(call, {
    toolName: TOOL_NAME,
    title: `Add ${blocks} ${plural(blocks, 'block')} ${place.summary}`,
    ...{ place, position, markdown, blocks, warnings: await checkContent(notes, markdown) },
    keepsLocal: await addsToProject(call, place),
  });
}

export function insertBlocksTool(approvals: ApprovalFlow): ToolDef {
  return {
    name: TOOL_NAME,
    kind: 'write',
    description: `Add blocks to a page or under a block. In a project, leave the place out to add them under its "${PROJECT_HEADING.notes}".`,
    inputSchema: INPUT_SCHEMA,
    label: ({ page }) =>
      `proposing new blocks${page ? ` on "${displayText(page).slice(0, MAX_QUOTED_TEXT_CHARS)}"` : ''}`,
    run: approvals.runner(TOOL_NAME, prepareInsert),
  };
}
