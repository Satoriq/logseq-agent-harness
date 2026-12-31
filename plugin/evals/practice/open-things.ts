import { PRACTICE_TEXT } from './practice-constants.ts';

type Closable = { close(): Promise<void> };

/** Closes everything that is open when the user stops a run, so that no Orchestrator and no graph is left behind. */
export class OpenThings {
  readonly #closers = new Set<() => Promise<void>>();
  #isStopping = false;

  constructor() {
    process.once('SIGINT', () => {
      console.log(PRACTICE_TEXT.stopping);
      this.#isStopping = true;
      void this.closeAll().finally(() => process.exit(1));
    });
  }

  /** Returns a function that closes this one thing, once. */
  add(close: () => Promise<void>): () => Promise<void> {
    const closeOnce = async (): Promise<void> => {
      if (this.#closers.delete(closeOnce)) await close();
    };

    this.#closers.add(closeOnce);
    return closeOnce;
  }

  /**
   * Opens something that takes a while. When the user stops the run meanwhile, it is closed as soon as it is open, and
   * nothing else is opened any more: this then waits for the end of the process.
   */
  async open<Thing extends Closable>(
    start: () => Promise<Thing>,
  ): Promise<{ thing: Thing; close: () => Promise<void> }> {
    if (this.#isStopping) return Promise.withResolvers<never>().promise;

    const opening = start();
    const close = this.add(async () => {
      const thing = await opening.catch(() => null);
      await thing?.close();
    });

    try {
      return { thing: await opening, close };
    } catch (failure) {
      await close();
      throw failure;
    }
  }

  async closeAll(): Promise<void> {
    await Promise.allSettled([...this.#closers].map((close) => close()));
  }
}

export type PlaceCount = {
  /** How many entries are worked on at the same time. */
  places: number;
  /** Asked before each entry: true ends the work early. */
  isEnough?: () => boolean;
};

/**
 * Works through a list. `slot` tells apart what goes on at the same time. When one entry breaks, the others that are
 * at work come to their end first, so that nothing is opened any more once this has failed.
 */
export async function workInPlaces<Entry>(
  entries: readonly Entry[],
  { places, isEnough = () => false }: PlaceCount,
  work: (entry: Entry, slot: number) => Promise<void>,
): Promise<void> {
  const waiting = [...entries];

  const workAt = async (slot: number): Promise<void> => {
    while (waiting.length > 0 && !isEnough()) await work(waiting.shift() as Entry, slot);
  };

  const endings = await Promise.allSettled(
    Array.from({ length: places }, (_, index) =>
      workAt(index + 1).catch((failure: unknown) => {
        waiting.length = 0;
        throw failure;
      }),
    ),
  );
  for (const ending of endings) if (ending.status === 'rejected') throw ending.reason;
}
