import type { BoundedQuery } from './sdk-graph-queries.ts';

/** The fixed graph-port subset implemented by Logseq's plugin SDK. */
export type SdkDatabase = {
  datascriptQuery<T = unknown>(query: string, ...inputs: unknown[]): Promise<T>;
};

export type SdkGraphPortOptions = {
  db: SdkDatabase;
  /** Identity only: the adapter always queries the graph currently served by its host. */
  graph: string | null;
  propsTtlMs?: number;
  now?: () => number;
  /** Leaves out where the text of an investigation is from. Only for the reads that look that up. */
  isPlain?: boolean;
};

export type SdkGraphSchema = 'db' | 'legacy' | 'unknown';

export type SdkGraphReadiness = {
  graph: string | null;
  properties: number;
  schema: SdkGraphSchema;
  /** Only the DB schema has the strict, shared normalization contract at this migration stage. */
  supported: boolean;
};

export type QueryRequest<T> = {
  query: string | BoundedQuery;
  inputs: readonly unknown[];
  mapResult: (result: unknown) => T;
  enforceResultLimit: boolean;
  preserveGraphError: boolean;
};
