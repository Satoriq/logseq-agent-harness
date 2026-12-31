import type { AdvancedGraphTools } from '../../configuration/orchestrator-settings/index.ts';
import type { CliRequest, CliResult } from '../logseq-cli/index.ts';

export type AdvancedGraphToolDeps = {
  run: (request: CliRequest) => Promise<CliResult>;
  graph: () => string | null;
  ensureGraph: () => Promise<void>;
  settings: () => Promise<AdvancedGraphTools>;
};
