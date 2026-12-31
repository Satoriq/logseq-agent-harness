/** Removes the entry that was added first. Does nothing for an empty map. */
export function deleteOldest<Value>(entries: Map<string, Value>): void {
  entries.delete(entries.keys().next().value as string);
}
