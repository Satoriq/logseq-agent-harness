import { inertGraphText } from '../../../../core/src/shared/inert-text.ts';
import { tagsEdn } from '../graph-write-text.ts';
import type { ToolDef } from '../tool-contracts/index.ts';
import { Investigations } from '../../investigations/investigations.ts';
import { AiTag } from './ai-tag.ts';
import { ApprovalFlow } from './approval-flow.ts';
import { createPageTool } from './create-page.ts';
import { createTaskTool } from './create-task.ts';
import { GraphWriter } from './graph-writer.ts';
import { ensureAccessEntryEdn } from './graph-tags.ts';
import { importTool } from './import-tool.ts';
import { insertBlocksTool } from './insert-blocks.ts';
import { investigationTools } from './investigation-tools.ts';
import { linkNotesTool } from './link-notes.ts';
import { markPageTool } from './mark-page.ts';
import { forgetTool, rememberTool } from './memory-tools.ts';
import { moveBlocksTool } from './move-blocks.ts';
import { startPlanTool, updatePlanTool } from './plan-tools.ts';
import { createPropertyTool, updatePropertySchemaTool } from './property-tools.ts';
import { recordInProjectTool } from './record-in-project.ts';
import { removeBlocksTool } from './remove-blocks.ts';
import { removePagesTool } from './remove-pages.ts';
import { renamePageTool } from './rename-page.ts';
import { prepareSavedChat, SAVE_CHAT } from './save-chat.ts';
import { saveImageTool } from './save-image.ts';
import { createTagTool, updateTagTool } from './tag-tools.ts';
import type { GraphActions, GraphWrites, ReplyInput, WriteToolDeps } from './types.ts';
import { updateBlocksTool } from './update-blocks.ts';
import { updatePageTool } from './update-page.ts';

export { AUTO_GRACE_MS } from './approval-flow.ts';
export { MARK_TOOL } from './mark-page.ts';
export { CHAT_TAG } from './save-chat.ts';
export { normalizeOutline } from '../graph-write-text.ts';
export type { GraphActions, OwnBlocks, ReplyInput, SaveChatInput, WriteToolDeps } from './types.ts';

/**
 * Write tools. Nothing is written until you click Apply on the card in the panel; approval-flow.ts
 * runs that sequence and each tool's file prepares its own card. The top block of whatever the AI
 * writes is tagged #ai by default (config "aiTag"); blocks under an already-tagged block are not tagged again,
 * so a poem keeps one tag on its title.
 */

export const DEFAULT_AI_TAG = 'ai';
const COMMENT_TAG = 'Comment';

/**
 * Adds a reply as one block. Nobody reviewed it, so it is stored as plain words: no links, tags,
 * properties, images or macros. A local model may have read private notes, so its reply stays local.
 */
async function postReply(
  dependencies: WriteToolDeps,
  aiTag: AiTag,
  { uuid, text, comment, locality }: ReplyInput,
): Promise<string[]> {
  await dependencies.ensureGraph();
  const writer = GraphWriter.forOpenGraph(dependencies);
  const tag = await aiTag.forWrite(writer);
  const tags = [...(comment ? [COMMENT_TAG] : []), ...(tag ? [tag.title] : [])];
  const access = locality === 'local' ? await ensureAccessEntryEdn(writer, 'local-only') : null;
  const cliResult = await writer.apply(['upsert', 'block'], {
    'target-uuid': uuid.toLowerCase(),
    pos: comment ? 'sibling' : 'last-child',
    content: inertGraphText(text, Number.MAX_SAFE_INTEGER),
    ...(access ? { 'update-properties': `{${access}}` } : {}),
    ...(tags.length ? { 'update-tags': tagsEdn(tags) } : {}),
  });
  return writer.resultUuids(cliResult);
}

type WriteParts = {
  dependencies: WriteToolDeps;
  approvals: ApprovalFlow;
  aiTag: AiTag;
  investigations: Investigations | undefined;
};

function graphActions({ dependencies, approvals, aiTag, investigations }: WriteParts): GraphActions {
  const saveChat = approvals.runner(SAVE_CHAT, prepareSavedChat);

  return {
    memoryDependencies: dependencies,
    ...(investigations ? { investigations } : {}),
    recentlyWritten: (id) => aiTag.writtenAt(dependencies.graph, id) !== null,
    lastWrittenAt: (id) => aiTag.writtenAt(dependencies.graph, id),
    saveChat: (input, toolContext) => saveChat(input, toolContext),
    postReply: (reply) => postReply(dependencies, aiTag, reply),
    undoChange: (approvalId) => approvals.undo(approvalId),
  };
}

export function graphWrites(dependencies: WriteToolDeps): GraphWrites {
  const aiTag = new AiTag(dependencies.aiTag ?? DEFAULT_AI_TAG);
  const approvals = new ApprovalFlow(dependencies, aiTag);
  const { editorActions, memory, chatImages, imports, isInvestigating: isRunning = () => false } = dependencies;
  const investigations = dependencies.investigations && new Investigations(dependencies, dependencies.investigations);

  return {
    tools: [
      insertBlocksTool(approvals),
      updateBlocksTool(approvals),
      updatePageTool(approvals),
      moveBlocksTool(approvals),
      ...(editorActions ? [renamePageTool(approvals, editorActions)] : []),
      linkNotesTool(approvals),
      createTaskTool(approvals),
      startPlanTool(approvals),
      ...(dependencies.own ? [updatePlanTool(approvals)] : []),
      createPageTool(approvals),
      recordInProjectTool(approvals),
      ...(chatImages ? [saveImageTool(approvals, chatImages)] : []),
      ...(imports ? [importTool(approvals, imports)] : []),
      ...(investigations ? investigationTools(approvals, { dependencies, investigations, isRunning }) : []),
      createTagTool(approvals),
      updateTagTool(approvals),
      createPropertyTool(approvals),
      updatePropertySchemaTool(approvals),
      removeBlocksTool(approvals),
      removePagesTool(approvals),
      ...(memory ? [rememberTool(approvals, memory), forgetTool(approvals, memory)] : []),
    ],
    localTools: [markPageTool(approvals)],
    actions: graphActions({ dependencies, approvals, aiTag, investigations }),
  };
}

export function writeTools(dependencies: WriteToolDeps): ToolDef[] {
  return graphWrites(dependencies).tools;
}
