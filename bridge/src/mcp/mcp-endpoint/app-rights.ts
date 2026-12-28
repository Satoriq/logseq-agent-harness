import { CHATGPT_APP } from '../../../../core/src/contracts/connected-apps.ts';
import type { ToolDef } from '../../tools/tool-contracts/index.ts';
import type { McpClient } from './types.ts';

/** What each kind of connected app may use and read. */

/** Memory and past chats follow the user into every chat, so they stay with the panel. */
const APP_HIDDEN_TOOLS = new Set(['remember', 'forget', 'read_memory', 'read_past_chats']);
/** Such an app still saves no memory: what is remembered goes into every chat of the panel. */
const HIDDEN_FROM_CHAT_LIKE_APPS = new Set(['remember', 'forget']);
/**
 * The user's decision of 2026-12-29: these read what a cloud model in the panel reads, so memory and saved chats too.
 * Only for a connection to a whole graph. An app that is tied to a project gets no memory, and only its own chats.
 */
const CHAT_LIKE_APPS: ReadonlySet<string> = new Set(['claude-desktop', 'codex', CHATGPT_APP]);

/**
 * What a connection limited to one project gets. Each of these stays inside the project by itself. A new tool
 * stays out until it is listed here, and so do the lists of the whole graph's tags and properties.
 */
const PROJECT_TOOLS: ReadonlySet<string> = new Set([
  ...[
    'open_project',
    'get_page',
    'get_pages',
    'get_block',
    'get_backlinks',
    'search_blocks',
    'search_pages',
    'search_knowledge',
    'read_project_chats',
  ],
  'argument_map',
  ...['list_nodes', 'list_pages', 'list_tasks', 'list_yesterday_blocks', 'find_by_property'],
  ...[
    'insert_blocks',
    'link_notes',
    'create_task',
    'start_plan',
    'create_page',
    'record_in_project',
    'import_to_project',
    'start_investigation',
    'next_notes',
    'save_findings',
    'update_blocks',
    'update_page',
    'move_blocks',
    'rename_page',
  ],
  ...['remove_blocks', 'remove_pages'],
]);

export function readsLikeChat({ client, project, connection }: McpClient): boolean {
  return project === undefined && connection !== undefined && CHAT_LIKE_APPS.has(client);
}

/**
 * A connected desktop app cannot control the user's Logseq window. Raw graph tools stay
 * inside ordinary chats because connected apps can have unrelated tools beside our notes.
 * Note search and page renames reach Logseq through the Connected apps channel (`apps`).
 */
export function isForApp({ name, kind, chatOnly, apps }: ToolDef, app: McpClient): boolean {
  const hidden = readsLikeChat(app) ? HIDDEN_FROM_CHAT_LIKE_APPS : APP_HIDDEN_TOOLS;
  if (hidden.has(name) || kind === 'editor') return false;
  if (app.project?.isLimited && !PROJECT_TOOLS.has(name)) return false;

  return chatOnly !== true || apps === true;
}
