import type { Runtime } from '../../application/orchestrator-runtime/index.ts';
import type { OrchestratorConfig, DataPaths } from '../../configuration/orchestrator-configuration/index.ts';
import type { Effort } from '../../providers/provider-types.ts';

export type CheckOutput = (line: string) => void;
export type ProviderCheckOptions = {
  config: OrchestratorConfig;
  paths: DataPaths;
  page: string;
  providerId: string;
  model: string;
  effort: Effort;
  providerLabel: string;
  commandLine: (runtime: Runtime, port: number) => string;
  web?: boolean;
  out?: CheckOutput;
};
