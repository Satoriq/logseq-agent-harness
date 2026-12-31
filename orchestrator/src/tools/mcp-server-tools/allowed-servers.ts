import type { Locality } from '../../../../core/src/policy/privacy-policy.ts';

export type ServerUse = { chatId: string | undefined; serverId: string; locality: Locality };

/**
 * The servers each chat may use without waiting, by the user's "Allow for this chat". Kept until the Orchestrator restarts.
 * A local model can hold private notes, so an answer given to a cloud model's card doesn't cover it.
 */
export class AllowedServers {
  readonly #usesByChat = new Map<string, Set<string>>();

  allow({ chatId, serverId, locality }: ServerUse): void {
    if (chatId === undefined) return;

    const uses = this.#usesByChat.get(chatId) ?? new Set();
    this.#usesByChat.set(chatId, uses.add(useKey(serverId, locality)));
  }

  has({ chatId, serverId, locality }: ServerUse): boolean {
    return chatId !== undefined && this.#usesByChat.get(chatId)?.has(useKey(serverId, locality)) === true;
  }
}

function useKey(serverId: string, locality: Locality): string {
  return `${locality}:${serverId}`;
}
