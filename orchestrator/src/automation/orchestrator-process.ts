import { fileURLToPath } from 'node:url';

/** Facts about the Orchestrator as a program, for whatever starts it at login. */

const HEALTH_REQUEST_TIMEOUT_MS = 1_500;

/** Set to "1" in whatever starts the Orchestrator at login. */
export const LOGIN_START_VARIABLE = 'LOGSEQ_AI_AGENT';

/** The stable CLI entry, outside `src/`, that launchd, systemd and the Startup folder invoke. */
export const ORCHESTRATOR_SCRIPT = fileURLToPath(new URL('../../bin/logseq-ai-orchestrator.ts', import.meta.url));

export async function isOrchestratorHealthy(port: number): Promise<boolean> {
  try {
    const response = await fetch(`http://127.0.0.1:${port}/v1/health`, {
      signal: AbortSignal.timeout(HEALTH_REQUEST_TIMEOUT_MS),
    });
    return response.ok;
  } catch {
    return false;
  }
}
