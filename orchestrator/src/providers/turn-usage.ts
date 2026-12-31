export type Usage = Record<string, number>;

export function addUsage(first: Usage, second: Usage = {}): Usage {
  const names = new Set([...Object.keys(first), ...Object.keys(second)]);
  return Object.fromEntries([...names].map((name) => [name, (first[name] ?? 0) + (second[name] ?? 0)]));
}
