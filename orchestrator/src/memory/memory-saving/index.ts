import { ORCHESTRATOR_EVENT } from '../../../../core/src/contracts/orchestrator-events.ts';
import type { OrchestratorEvent } from '../../../../core/src/contracts/orchestrator-events.ts';
import type { StoredMessage } from '../../../../core/src/contracts/chat-records.ts';
import type { ChatStore } from '../../chats/chat-store/index.ts';

/** Known research and memory steps allow automatic saves. Unknown tools still ask. */
const AUTO_SAVE_STEPS: ReadonlySet<string> = new Set([
  'remember',
  'forget',
  'read_memory',
  // Codex and Claude can discover the Logseq tools before calling them.
  'tool_search',
  'ToolSearch',
  'WaitForMcpServers',
  // Search events are normalized across providers. Claude reports page fetches separately.
  'web_search',
  'WebFetch',
  'search_knowledge',
  'search_blocks',
  'search_pages',
  'get_page',
  'get_pages',
  'get_block',
  'get_backlinks',
  'list_yesterday_blocks',
  'list_tasks',
  'list_pages',
  'list_tags',
  'search_tags',
  'search_properties',
  'list_nodes',
  'list_properties',
  'find_by_property',
]);

/** Attachments are eligible. Raw tool messages and unknown part types still require review. */
const AUTO_SAVE_PARTS: ReadonlySet<string> = new Set(['text', 'file', 'pdf', 'image']);

/** Check the entire recorded chat because earlier tool results can remain in context. */
export function allowsAutomaticMemory(
  messages: readonly StoredMessage[],
  activities: readonly OrchestratorEvent[],
  turnId: string,
): boolean {
  if (messages.some((message) => message.parts.some((part) => !AUTO_SAVE_PARTS.has(part.type)))) return false;

  const recordedTurns = new Set<string | undefined>();

  for (const event of activities) {
    if (event.type === ORCHESTRATOR_EVENT.turnStart) recordedTurns.add(event.turnId);
    if (event.type === ORCHESTRATOR_EVENT.toolStart && !AUTO_SAVE_STEPS.has(event.data.name)) return false;
  }

  const turnIds = messages.map((message) => message.meta?.turnId);
  return [...turnIds, turnId].every((id) => id !== undefined && recordedTurns.has(id));
}

export type MemorySavingOptions = {
  store: Pick<ChatStore, 'messages' | 'activities'>;
  settings: { memoryAuto: () => Promise<boolean> };
};

/** Whether a memory from this reply may be saved without a card. */
export function memorySaving({ store, settings }: MemorySavingOptions) {
  return async ({ chatId, turnId }: { chatId?: string; turnId?: string }): Promise<boolean> => {
    if (!chatId || !turnId || !(await settings.memoryAuto())) return false;

    const [messages, activities] = await Promise.all([store.messages(chatId), store.activities(chatId)]);
    return allowsAutomaticMemory(messages, activities, turnId);
  };
}
