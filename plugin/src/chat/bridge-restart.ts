import { wait } from '../shared/wait.ts';
import type { BridgeClient } from '../transport/bridge-client/index';
import { ENGINE_CONTROL_LIMIT } from './engine-control-dialog-constants.ts';

async function answersHealthCheck(bridge: BridgeClient): Promise<boolean> {
  try {
    await bridge.health(ENGINE_CONTROL_LIMIT.restartHealthTimeoutMs);
    return true;
  } catch {
    // Still restarting; the caller polls again.
    return false;
  }
}

/** Polls until a restarted Bridge answers. The status refresh afterwards explains a slow or failed restart. */
export async function waitForRestartedBridge(bridge: BridgeClient): Promise<void> {
  for (let attempt = 0; attempt < ENGINE_CONTROL_LIMIT.restartPollAttempts; attempt += 1) {
    await wait(ENGINE_CONTROL_LIMIT.restartPollIntervalMs);
    if (await answersHealthCheck(bridge)) return;
  }
}
