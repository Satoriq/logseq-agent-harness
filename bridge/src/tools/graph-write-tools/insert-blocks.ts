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
import { checkContent, refuseLooseningTags } from './written-content.ts';

const TOOL_NAME = 'insert_blocks';

const INPUT_SCHEMA: ToolDef['inputSchema'] = objectInput(
  {
    page: { type: 'string', description: 'Title of an existing page' },
    parent_uuid: { type: 'string', description: 'Block uuid ([id:...] from a read)' },
    position: { type: 'string', enum: ['last-child', 'first-child', 'after'] },
    markdown: { type: 'string', description: 'Outline, e.g. "- Summary\\n  - point one"' },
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
    description:
      'Propose adding blocks to the graph. The user sees a preview and must approve it. Give either "page" (adds at the end of that page, or at the start with position "first-child") ' +
      'or "parent_uuid" (adds as children of that block, or right after it with position "after"). In a project, leave both out to add under its "Notes". "markdown" is a Logseq outline: "- block" lines, two spaces per level for children.',
    inputSchema: INPUT_SCHEMA,
    label: ({ page }) =>
      `proposing new blocks${page ? ` on "${displayText(page).slice(0, MAX_QUOTED_TEXT_CHARS)}"` : ''}`,
    run: approvals.runner(TOOL_NAME, prepareInsert),
  };
}
