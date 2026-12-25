import { CHAT_PAGE } from '../contracts/chat-memory.ts';
import type { ToolContext } from '../contracts/tool.ts';

/**
 * Who finds saved chats with a search. The user's own chat in the panel does, with its Kraken and planner, and so does an app that is connected to
 * a whole graph, which reads what a cloud model in the panel reads. An app that is tied to a project finds the chats of
 * that project. The user's switches decide for @ai, jobs and browser-local models.
 */

type ChatReader = Pick<
  ToolContext,
  'chatId' | 'client' | 'isPanelChat' | 'ownChats' | 'project' | 'readsChats' | 'readsLikeChat'
>;

function appFindsPastChats({ ownChats, project, readsLikeChat }: ChatReader): boolean {
  return ownChats !== undefined || (readsLikeChat === true && project === undefined);
}

export function findsPastChats(reader: ChatReader): reader is ChatReader & { chatId: string } {
  const { chatId, client, isPanelChat, project, readsChats } = reader;
  if (chatId === undefined || readsChats === false) return false;
  if (client !== undefined) return appFindsPastChats(reader);
  if (isPanelChat !== true && readsChats !== true) return false;

  return project === undefined || (project.isLimit !== true && project.chats !== undefined);
}

const NO_CHATS: ReadonlySet<string> = new Set();

/**
 * The only saved chats that a search may show, by the block each one starts with, when the search is kept to a project
 * or the reader is an app that is tied to one. Undefined for a search without such a limit.
 */
export async function chatsOfProject(reader: ChatReader): Promise<ReadonlySet<string> | undefined> {
  const { ownChats, project } = reader;
  if (ownChats === undefined && project === undefined) return undefined;
  if (!findsPastChats(reader)) return NO_CHATS;

  return (await (ownChats ?? project?.chats)?.()) ?? NO_CHATS;
}

/** The page that a reader never gets once the user switched past chats off for it, not even by its name. */
export function pagesWithoutChats(readsChats: boolean | undefined): readonly string[] {
  return readsChats === false ? [CHAT_PAGE] : [];
}
