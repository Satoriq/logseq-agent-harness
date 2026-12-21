type Defined<Value extends object> = { [Key in keyof Value]?: Exclude<Value[Key], undefined> };

/** Returns a shallow copy without own properties whose value is undefined. */
export function omitUndefined<Value extends object>(value: Value): Defined<Value> {
  const definedEntries = Object.entries(value).filter(([, entryValue]) => entryValue !== undefined);
  return Object.fromEntries(definedEntries) as Defined<Value>;
}

/** Returns a shallow copy without the named properties. */
export function omitKeys<Value extends object, Key extends keyof Value>(
  value: Value,
  keys: readonly Key[],
): Omit<Value, Key> {
  const omitted = new Set<PropertyKey>(keys);
  return Object.fromEntries(Object.entries(value).filter(([key]) => !omitted.has(key))) as Omit<Value, Key>;
}

const sameValue = (first: unknown, second: unknown): boolean =>
  first === second || JSON.stringify(first) === JSON.stringify(second);

/**
 * Returns the properties of `updated` whose values differ from `previous`.
 * Values are compared by their JSON form, so equal nested objects count as unchanged.
 */
export function changedProperties<Value extends object>(updated: Value, previous: Value | undefined): Partial<Value> {
  if (!previous) return { ...updated };

  const changedEntries = Object.entries(updated).filter(
    ([key, entryValue]) => !sameValue(entryValue, (previous as Record<string, unknown>)[key]),
  );
  return Object.fromEntries(changedEntries) as Partial<Value>;
}
