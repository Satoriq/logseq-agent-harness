import { uuidLiteral } from '../../../core/src/graph/sdk-graph-queries.ts';

export { ednString } from '../../../core/src/graph/edn-serialization.ts';

/** Refuses anything that isn't an id, so a list of them is safe in a query. */
export function ednUuids(uuids: readonly string[]): string {
  return `[${uuids.map(uuidLiteral).join(' ')}]`;
}
