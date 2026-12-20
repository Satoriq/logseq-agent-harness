/** Serialize work within a chat while allowing independent chats to proceed. */
export class ChatLocks {
  readonly #locks = new Map<string, Promise<void>>();

  async run<Result>(chatId: string, work: () => Promise<Result>): Promise<Result> {
    const previousLock = this.#locks.get(chatId) ?? Promise.resolve();
    const { promise: marker, resolve: release } = Promise.withResolvers<void>();
    this.#locks.set(chatId, marker);
    await previousLock;

    try {
      return await work();
    } finally {
      release();
      if (this.#locks.get(chatId) === marker) this.#locks.delete(chatId);
    }
  }
}
