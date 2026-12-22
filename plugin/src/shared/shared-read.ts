/** Callers that ask while a read runs share its answer. Nothing is kept once it ended. */
export function sharedRead<T>(read: () => Promise<T>): () => Promise<T> {
  let running: Promise<T> | undefined;

  return () => {
    running ??= read().finally(() => {
      running = undefined;
    });
    return running;
  };
}
