import type { ReadToolDeps } from './graph-read-contracts.ts';
import { ToolInputError } from './tool-contracts.ts';
import { TOOL_ERROR } from './tool-errors.ts';

type GuardedDependencies = Pick<ReadToolDeps, 'reader' | 'policy' | 'ensureGraph'>;

/**
 * The property list is cached, and a mark in a property it doesn't know can't be read. When a rule's property is
 * missing from the list, the list is loaded again, so a new mark counts at once. Such a property is rarely new, so
 * the read runs meanwhile, and only a list that did change makes it run again.
 */
async function readKnowingProperties<Result>(
  { reader, policy }: GuardedDependencies,
  read: () => Promise<Result>,
): Promise<Result> {
  const properties = await reader.properties();
  const known = new Set([...properties.values()].map((property) => property.title.toLowerCase()));
  if (policy.ruleProperties().every((name) => known.has(name))) return read();

  if (!reader.refreshProperties) {
    reader.dropPropertyCache();
    return read();
  }

  const early = read();
  // It may fail because of the old list. Whoever waits for it below still gets the error.
  early.catch(() => undefined);
  return (await reader.refreshProperties()) === properties ? early : read();
}

/**
 * Runs one filtered read of the open graph, which must start from nothing each time it is called. When the graph or the privacy rules change while it runs,
 * part of it was checked against other rules, so the result is thrown away.
 */
export async function guardedRead<Result>(
  dependencies: GuardedDependencies,
  read: () => Promise<Result>,
): Promise<Result> {
  const { reader, policy, ensureGraph } = dependencies;
  await ensureGraph();
  const { graph, graphRevision } = reader;
  const { revision } = policy;
  const result = await readKnowingProperties(dependencies, read);

  if (reader.graphRevision !== graphRevision || reader.graph !== graph || policy.revision !== revision) {
    throw new ToolInputError(TOOL_ERROR.graphChanged);
  }

  return result;
}
