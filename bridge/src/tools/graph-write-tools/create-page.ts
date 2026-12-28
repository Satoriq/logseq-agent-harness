import { PROJECT_HEADING } from '../../../../core/src/contracts/projects.ts';
import { objectInput } from '../../../../core/src/tools/input-schema.ts';
import type { GNode } from '../../graph/graph-entities/index.ts';
import { HIDDEN_MARK } from '../../policy/privacy-redaction.ts';
import { displayText } from '../../../../core/src/shared/text-format.ts';
import { MAX_QUOTED_TEXT_CHARS } from '../../../../core/src/shared/text-limits.ts';
import { LINE_BREAK_CHARACTER } from '../../../../core/src/shared/text-patterns.ts';
import { tagsEdn } from '../graph-write-text.ts';
import { argString, ToolInputError } from '../tool-contracts/index.ts';
import type { ToolDef } from '../tool-contracts/index.ts';
import type { ApprovalFlow, WriteCall } from './approval-flow.ts';
import type { GraphWriter } from './graph-writer.ts';
import { WRITE_CARD_TITLE } from './graph-write-tools-constants.ts';
import { homeProjectPlace, type ProjectPlace } from './project-place.ts';
import type { Prepared } from './types.ts';
import { textArg } from './write-args.ts';

const TOOL_NAME = 'create_page';
const LINK_BREAKING_CHARACTER = /[[\]#/]/u;

/** A page that doesn't exist yet, for asking the privacy rules about its title. */
function unsavedPage(title: string): GNode {
  return {
    id: -1,
    uuid: null,
    title,
    name: title.toLowerCase(),
    ident: null,
    pageId: null,
    parentId: null,
    order: '',
    journalDay: null,
    status: null,
    tags: [],
    refs: [],
    props: new Map(),
    properties: [],
    createdAt: null,
    updatedAt: null,
    createdFromProperty: null,
    parent: null,
  };
}

/** So that the new page belongs to the project of the chat or connection that made it. */
async function listInProject(place: ProjectPlace, writer: GraphWriter, title: string): Promise<void> {
  await writer.apply(
    ['upsert', 'block'],
    { ...(await place.options(writer)), pos: 'last-child', content: `[[${title}]]` },
    `created page "${title}", but it could not be added to the project: `,
  );
}

async function preparePage({ toolArguments, toolContext, writer, notes, aiTag }: WriteCall): Promise<Prepared> {
  // Logseq writes "é" in one way only. The other way would look like a new page and list the old one here.
  const title = argString(toolArguments, 'title', { required: true, max: 200 }).trim().normalize('NFC');
  if (title === '' || LINE_BREAK_CHARACTER.test(title)) throw new ToolInputError('"title" must be one line');
  if (title.toLowerCase().includes(HIDDEN_MARK)) throw new ToolInputError(`the title contains "${HIDDEN_MARK}"`);

  // A new page must not land somewhere the user's rules hide (e.g. a denied namespace).
  if ((await notes.reader.pageByTitle(title)) || !notes.canSee(unsavedPage(title))) {
    throw new ToolInputError(`A page named "${title}" can't be created (it may already exist).`);
  }

  notes.addNewTitle(title);
  const place = await homeProjectPlace(notes, toolContext, PROJECT_HEADING.pages);

  if (place && LINK_BREAKING_CHARACTER.test(title)) {
    throw new ToolInputError('"title" of a page in a project can\'t have [, ], # or /');
  }

  return {
    approval: {
      tool: TOOL_NAME,
      title: WRITE_CARD_TITLE.createPage,
      target: place ? `new page, listed ${place.target}` : 'new page',
      body: { kind: 'text', text: title },
      warnings: [],
    },
    targetUuids: [],
    apply: async () => {
      const cliResult = await writer.apply(['upsert', 'page'], {
        page: title,
        ...(aiTag ? { 'update-tags': tagsEdn([aiTag.title]) } : {}),
      });
      const uuids = await writer.resultUuids(cliResult);
      if (place) await listInProject(place, writer, title);

      const summary = `created page "${title}"`;
      return { summary, short: summary, targetUuids: uuids, created: uuids };
    },
  };
}

export function createPageTool(approvals: ApprovalFlow): ToolDef {
  return {
    name: TOOL_NAME,
    kind: 'write',
    description: 'Create an empty page. insert_blocks then fills it.',
    inputSchema: objectInput({ title: textArg('Its title, without [ ] # and /') }, ['title']),
    label: ({ title }) => `proposing page "${displayText(title).slice(0, MAX_QUOTED_TEXT_CHARS)}"`,
    run: approvals.runner(TOOL_NAME, preparePage),
  };
}
