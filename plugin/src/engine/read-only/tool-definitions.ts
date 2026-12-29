import { objectInput } from '../../../../core/src/tools/input-schema.ts';
import { ToolInputError } from '../tool-runner/index.ts';
import type { ToolContext, ToolDef, ToolOutput } from '../tool-runner/index.ts';
import type { GNode } from '../../../../core/src/graph/graph-entities.ts';
import { blockRefMark } from './block-ref-constants.ts';
import { PluginEngineReadToolError } from './errors.ts';
import type { PluginEngineGetPageInput, PluginEngineReadOnlyToolPort, PluginEngineSearchPagesInput } from './types.ts';
import { MAX_PAGE_TITLE_CHARS, MAX_QUOTED_TEXT_CHARS } from '../../../../core/src/shared/text-limits.ts';
import { displayText } from '../../../../core/src/shared/text-format.ts';

const SEARCH_PAGES_DESCRIPTION = 'Find pages by text in their title. It shows only titles: read a page with get_page.';
const GET_PAGE_DESCRIPTION =
  "Read a page as an outline, with the status of its tasks. The page's tags and other properties are not shown.";
const GET_PAGE_REFS = ` ${blockRefMark('b2')} after a block is its reference for the write tools.`;

const CONTROL_CHARACTER_RUN = /(?:(?![\u0080-\u009F])\p{Cc})+/gu;

function labelText(value: unknown, maxChars = MAX_QUOTED_TEXT_CHARS): string {
  return displayText(value).replace(CONTROL_CHARACTER_RUN, ' ').trim().slice(0, maxChars);
}

function onlyArguments(argumentsRecord: Record<string, unknown>, allowed: readonly string[]): void {
  for (const key of Object.keys(argumentsRecord)) {
    if (!allowed.includes(key)) throw new ToolInputError(`"${key}" is not supported by this beta read tool`);
  }
}

async function readOutput(operation: () => Promise<ToolOutput>): Promise<ToolOutput> {
  try {
    return await operation();
  } catch (error) {
    if (error instanceof PluginEngineReadToolError) throw new ToolInputError(error.message);

    throw error;
  }
}

/**
 * Converts the two bounded native read methods into ordinary shared ToolDefs.
 * It constructs no ToolRunner, reader, policy, model, audit, review or event
 * sink; a future composition layer must still inject all of those controls.
 */
export type PluginEngineAppendRefFactory = (chatId: string, turnId: string, node: GNode) => string;

function searchPagesDefinition(tools: PluginEngineReadOnlyToolPort): ToolDef {
  return {
    name: 'search_pages',
    kind: 'read',
    description: SEARCH_PAGES_DESCRIPTION,
    inputSchema: objectInput(
      {
        query: { type: 'string', description: 'Text to search page titles for' },
        limit: { type: 'integer', minimum: 1, maximum: 50, description: 'Maximum results (default 20)' },
      },
      ['query'],
    ),
    label: (argumentsRecord) => `searching pages "${labelText(argumentsRecord.query)}"`,
    run: async (argumentsRecord, context: ToolContext): Promise<ToolOutput> => {
      onlyArguments(argumentsRecord, ['query', 'limit']);
      // The port validates every field itself.
      const input = argumentsRecord as PluginEngineSearchPagesInput;
      return readOutput(() => tools.searchPages(input, { locality: context.locality, project: context.project }));
    },
  };
}

function getPageDefinition(tools: PluginEngineReadOnlyToolPort, appendRef?: PluginEngineAppendRefFactory): ToolDef {
  return {
    name: 'get_page',
    kind: 'read',
    description: `${GET_PAGE_DESCRIPTION}${appendRef ? GET_PAGE_REFS : ''}`,
    inputSchema: objectInput(
      {
        title: { type: 'string', description: 'Page title, or a journal day: "today", "yesterday" or YYYY-MM-DD' },
        depth: { type: 'integer', minimum: 1, maximum: 20, description: 'Outline depth (default 10)' },
      },
      ['title'],
    ),
    label: (argumentsRecord) => `reading page "${labelText(argumentsRecord.title, MAX_PAGE_TITLE_CHARS)}"`,
    run: async (argumentsRecord, context: ToolContext): Promise<ToolOutput> => {
      onlyArguments(argumentsRecord, ['title', 'depth']);
      const { locality, chatId, turnId } = context;
      const handles =
        appendRef && chatId && turnId ? { appendRef: (node: GNode) => appendRef(chatId, turnId, node) } : {};
      const input = argumentsRecord as PluginEngineGetPageInput;
      return readOutput(() => tools.getPage(input, { locality, ...handles }));
    },
  };
}

export function pluginEngineReadOnlyToolDefinitions(
  tools: PluginEngineReadOnlyToolPort,
  appendRef?: PluginEngineAppendRefFactory,
): ToolDef[] {
  if (!tools || typeof tools.getPage !== 'function' || typeof tools.searchPages !== 'function') {
    throw new Error('plugin-engine read tool definitions require the bounded read-only port');
  }

  return [searchPagesDefinition(tools), getPageDefinition(tools, appendRef)];
}
