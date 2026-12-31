import { wait } from '../shared/wait.ts';
import type { OrchestratorClient } from '../transport/orchestrator-client/index';
import { ENGINE_CONTROL_LIMIT } from './engine-control-dialog-constants.ts';

async function answersHealthCheck(orchestrator: OrchestratorClient): Promise<boolean> {
  try {
    await orchestrator.health(ENGINE_CONTROL_LIMIT.restartHealthTimeoutMs);
    return true;
  } catch {
    // Still restarting; the caller polls again.
    return false;
  }
}

/** Polls until a restarted Orchestrator answers. The status refresh afterwards explains a slow or failed restart. */
export async function waitForRestartedOrchestrator(orchestrator: OrchestratorClient): Promise<void> {
  for (let attempt = 0; attempt < ENGINE_CONTROL_LIMIT.restartPollAttempts; attempt += 1) {
    await wait(ENGINE_CONTROL_LIMIT.restartPollIntervalMs);
    if (await answersHealthCheck(orchestrator)) return;
  }
}
