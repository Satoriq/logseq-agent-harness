import { ORCHESTRATOR_VERSION, isOlderVersion } from '../../../../core/src/contracts/orchestrator-version.ts';
import type { OrchestratorReport, OrchestratorServiceAction, OrchestratorServiceState } from './types.ts';

export type Launcher = 'start' | 'setup' | 'uninstall';

export function launcherFor(action: OrchestratorServiceAction, state: OrchestratorServiceState): Launcher {
  if (action === 'uninstall') return 'uninstall';
  if (action === 'start' || action === 'connect' || (action === 'restart' && state === 'session')) return 'start';

  return 'setup';
}

export function canAutoUpdate(report: OrchestratorReport): boolean {
  if (
    report === 'refused' ||
    !report.epoch ||
    !report.version ||
    !isOlderVersion(report.version, ORCHESTRATOR_VERSION)
  ) {
    return false;
  }

  const { agent } = report;
  if (agent?.busy !== false) return false;

  if (agent.session) return true;

  return agent.installed && agent.managed === true;
}

function hasChangedProcess(before: OrchestratorReport, after: OrchestratorReport): boolean {
  if (after === 'refused' || !after.version || isOlderVersion(after.version, ORCHESTRATOR_VERSION)) return false;
  if (before === 'refused') return false;
  if (!before.epoch) return true;

  return Boolean(after.epoch && after.epoch !== before.epoch);
}

export function loginReady({ agent }: Exclude<OrchestratorReport, 'refused'>): boolean {
  return Boolean(agent?.installed && agent.loaded && !agent.session && agent.managed !== false);
}

/** A healthy response from the old process or the wrong kind of service isn't a successful handover. */
export function replacementReady(
  action: 'install' | 'restart',
  before: OrchestratorReport,
  after: OrchestratorReport,
): boolean {
  if (after === 'refused' || !hasChangedProcess(before, after)) return false;

  if (action === 'install') return loginReady(after);

  return sameMode(before, after);
}

function sameMode(before: OrchestratorReport, { agent }: Exclude<OrchestratorReport, 'refused'>): boolean {
  if (before === 'refused') return false;
  if (before.agent?.session) return agent?.session === true;
  if (before.agent?.managed) return agent?.managed === true;

  return true;
}
