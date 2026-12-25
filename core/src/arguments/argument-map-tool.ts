import type { ToolDef } from '../contracts/tool.ts';
import { chainOf } from '../graph/graph-entities.ts';
import type { GNode } from '../graph/graph-entities.ts';
import { pageByTitleOrDay } from '../graph/page-lookup.ts';
import { isUuid } from '../shared/guards.ts';
import type { ReadToolDeps } from '../tools/graph-read-contracts.ts';
import { PAGE_NAME_ARG, quotedArgument, readRun } from '../tools/graph-read-request.ts';
import type { ReadRequest } from '../tools/graph-read-request.ts';
import { hiddenRefTargets } from '../tools/graph-read-rendering.ts';
import { objectInput } from '../tools/input-schema.ts';
import { argString, ToolInputError } from '../tools/tool-contracts.ts';
import { TOOL_ERROR } from '../tools/tool-errors.ts';
import { argumentMapFrom, claimsOn } from './argument-map.ts';
import { argumentMapText } from './argument-map-text.ts';

export const ARGUMENT_MAP = 'argument_map';
const MAX_TITLE_CHARS = 300;
const MAX_ID_CHARS = 64;
const NO_ARGUMENTS =
  'No claim here has notes for or against it yet. Use link_notes with "relation" to record that a note supports or opposes a claim.';
const NOT_FOUND = 'There is no such page or block.';

async function pageClaims({ dependencies, collector }: ReadRequest, title: string): Promise<GNode[]> {
  const page = await pageByTitleOrDay(dependencies.reader, title, (found) => collector.canOpen(found, []));
  if (!page) return [];

  return claimsOn(page, await dependencies.reader.pageBlocksWithChains(page.id)).filter((node) =>
    collector.canOpen(node, chainOf(node)),
  );
}

async function blockClaim({ dependencies, collector }: ReadRequest, uuid: string): Promise<GNode[]> {
  if (!isUuid(uuid)) throw new ToolInputError(TOOL_ERROR.blockUuid);

  const nodes = await dependencies.reader.byUuids([uuid]);
  return nodes.filter((node) => collector.canOpen(node, chainOf(node)));
}

async function startOf(request: ReadRequest): Promise<GNode[]> {
  const page = argString(request.args, 'page', { required: false, max: MAX_TITLE_CHARS });
  const uuid = argString(request.args, 'uuid', { required: false, max: MAX_ID_CHARS });
  if ((page === undefined) === (uuid === undefined)) throw new ToolInputError('give exactly one of "page" or "uuid"');

  return page === undefined ? blockClaim(request, uuid ?? '') : pageClaims(request, page);
}

export function argumentMapTool(dependencies: ReadToolDeps): ToolDef {
  return {
    name: ARGUMENT_MAP,
    kind: 'read',
    description:
      'Show the claims of a page, or one claim, with the notes that support or oppose them, and on to further claims. ' +
      'The result has a Mermaid diagram that you can copy into your answer.',
    inputSchema: objectInput({
      page: PAGE_NAME_ARG,
      uuid: { type: 'string', description: 'Block id of a claim, or of a note used as evidence' },
    }),
    label: ({ page, uuid }) => `reading the arguments around ${quotedArgument(page ?? uuid)}`,
    run: readRun(dependencies, async (request) => {
      const { collector } = request;
      const start = await startOf(request);
      if (start.length === 0) return collector.output(NOT_FOUND);

      const map = await argumentMapFrom(request, start);
      if (map.edges.length === 0) return collector.output(NO_ARGUMENTS);

      const notes = [...map.notes.values()];
      const hidden = await hiddenRefTargets(dependencies, collector, notes);
      for (const note of notes) collector.markSent(note);

      return collector.output(argumentMapText(map, hidden));
    }),
  };
}
