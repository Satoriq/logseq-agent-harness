import type { StoredMessage } from '../../chats/chat-store/index.ts';
import { transcriptFor } from '../../chats/chat-store/index.ts';
import type { ChatShare } from '../../../../core/src/contracts/chat-records.ts';
import type { Provider } from '../../providers/provider-types.ts';

/** Who may read a chat, before its text reaches a summarizer or a page that other models read. */

type Shares = Readonly<Record<string, ChatShare>>;
type Reader = Pick<Provider, 'id' | 'locality'>;

/**
 * True when the user answered "no" to sharing part of this chat with a cloud provider. Every cloud
 * model can read saved chats, so saving this one would give that provider what it was refused.
 */
export function wasRefused(messages: StoredMessage[], shares: Shares, providers: readonly Reader[]): boolean {
  const localIds = new Set(providers.filter(({ locality }) => locality === 'local').map(({ id }) => id));
  return Object.entries(shares).some(([id, { asked, upTo }]) => {
    if (localIds.has(id)) return false;

    const answered = messages.slice(0, asked);
    return transcriptFor(answered, { id, locality: 'cloud' }, upTo).length < answered.length;
  });
}

/** True when this provider may already see every message, so summarizing the chat shows it nothing new. */
export function seesAll(messages: StoredMessage[], shares: Shares, reader: Reader): boolean {
  return transcriptFor(messages, reader, shares[reader.id]?.upTo).length === messages.length;
}
