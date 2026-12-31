import { join } from 'node:path';
import { setTimeout as wait } from 'node:timers/promises';
import { runtimeEnvironment, runtimeProgram } from '../runtime/logseq-runtime.ts';
import { launchOrchestrator } from './background-service/default-dependencies.ts';
import { ORCHESTRATOR_SCRIPT, isOrchestratorHealthy } from './orchestrator-process.ts';
import type { AgentController, AgentControlAction } from './login-agent/types.ts';

const START_POLLS = 120;
const POLL_MS = 500;
const REPLY_DELAY_MS = 600;
const IDLE_MS = 180_000;
const CHECK_MS = 15_000;

/** Each authenticated client renews the same lease. Anonymous discovery cannot keep it alive. */
export class SessionLifetime {
  #lastUse = Date.now();
  #requests = 0;

  begin(): () => void {
    this.#requests += 1;

    return () => {
      this.#requests -= 1;
      this.#lastUse = Date.now();
    };
  }

  expired(busy: boolean): boolean {
    if (busy || this.#requests > 0) this.#lastUse = Date.now();

    return Date.now() - this.#lastUse >= IDLE_MS;
  }

  watch(busy: () => boolean, stop: () => void): () => void {
    const timer = setInterval(() => {
      if (this.expired(busy())) {
        clearInterval(timer);
        stop();
      }
    }, CHECK_MS).unref();
    return () => clearInterval(timer);
  }
}

function launchSession(logDir: string, replace: boolean): Promise<void> {
  return launchOrchestrator(
    { node: runtimeProgram(), script: ORCHESTRATOR_SCRIPT, environment: runtimeEnvironment() },
    join(logDir, 'orchestrator.log'),
    replace ? ['start', '--session', '--replace'] : ['start', '--session'],
  );
}

/** Never take over an existing listener. The panel verifies the pairing and version separately. */
export async function startSession(logDir: string, port: number): Promise<void> {
  if (await isOrchestratorHealthy(port)) return;

  await launchSession(logDir, false);

  for (let attempt = 0; attempt < START_POLLS; attempt += 1) {
    await wait(POLL_MS);
    if (await isOrchestratorHealthy(port)) return;
  }

  throw new Error(`The Orchestrator did not answer on port ${port}. See ${join(logDir, 'orchestrator.log')}`);
}

export function sessionController(agent: AgentController, logDir: string): AgentController {
  async function finish(restart: boolean): Promise<AgentControlAction> {
    const status = await agent.status();
    if (restart) await launchSession(logDir, true);

    setTimeout(() => process.emit('SIGTERM', 'SIGTERM'), REPLY_DELAY_MS).unref();
    return { status, scheduled: true, message: restart ? 'The session is restarting.' : 'The session is stopping.' };
  }

  return { ...agent, restart: () => finish(true), stop: () => finish(false) };
}
