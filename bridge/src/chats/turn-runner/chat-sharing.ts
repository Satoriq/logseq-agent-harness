import type { AuditLog } from '../../observability/audit-log/index.ts';
import type { Provider } from '../../providers/provider-types.ts';
import { audienceLookup, transcriptFor } from '../chat-store/index.ts';
import type { ChatMeta, ChatStore } from '../chat-store/index.ts';

export type ShareState = { ask: boolean; unseen: number; local: boolean };

/** What a provider can't see of this chat. `ask` is true if some of that is new since you last decided. */
export async function chatShareState(store: ChatStore, chatId: string, provider: Provider): Promise<ShareState> {
  const chat = await store.get(chatId);
  const share = chat?.shares?.[provider.id];
  const messages = await store.messages(chatId);
  const visible = new Set(transcriptFor(messages, provider, share?.upTo));
  const hidden = messages.filter((message) => !visible.has(message));
  const audienceForMessage = audienceLookup(messages);
  return {
    ask: messages.slice(share?.asked ?? 0).some((message) => !visible.has(message)),
    unseen: hidden.length,
    local: hidden.some((message) => audienceForMessage(message).locality !== 'cloud'),
  };
}

/** Keeps your answer with the chat, and returns how many messages it covers. */
async function recordShare(
  store: ChatStore,
  { id, shares }: ChatMeta,
  { providerId, shareApproved }: { providerId: string; shareApproved: boolean },
): Promise<number> {
  const asked = (await store.messages(id)).length;
  const upTo = shareApproved ? asked : (shares?.[providerId]?.upTo ?? 0);
  await store.update(id, { shares: { ...shares, [providerId]: { asked, upTo } } });
  return asked;
}

/** Saves and audits the answer. After a yes the provider starts a new session, which gets what was shared. */
export async function applyShare(
  { store, audit }: { store: ChatStore; audit: AuditLog },
  chat: ChatMeta,
  { provider, shareApproved }: { provider: Provider; shareApproved: boolean },
): Promise<void> {
  const messageCount = await recordShare(store, chat, { providerId: provider.id, shareApproved });
  await audit.record({
    kind: 'consent',
    chatId: chat.id,
    provider: provider.id,
    outcome: shareApproved ? `shared ${messageCount} messages` : 'not shared',
  });
  if (shareApproved) await provider.renewSession?.(chat.id);
}
