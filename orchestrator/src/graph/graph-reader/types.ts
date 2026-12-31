import type { SourceReads } from '../../../../core/src/graph/quoted-sources.ts';
import type { PropertyInfo } from '../graph-entities/index.ts';
import type { CliRequest, CliResult } from '../../tools/logseq-cli/index.ts';

export type CliRunner = (request: CliRequest) => Promise<CliResult>;
export type GraphReaderOptions = {
  run: CliRunner;
  graph: string | null;
  propsTtlMs?: number;
  /** What the answers and hypotheses of an investigation rest on. Without it, on every finding. */
  writtenFrom?: SourceReads['writtenFrom'];
};
export type GraphPullPattern = { pattern: string; props: Map<string, PropertyInfo> };
