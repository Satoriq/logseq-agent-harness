import { readFile } from 'node:fs/promises';
import type { TunnelProblem, TunnelStatus } from '../../../../core/src/contracts/connected-apps.ts';
import { HTTP_STATUS } from '../../../../core/src/contracts/http-status.ts';
import { isRecord } from '../../../../core/src/shared/guards.ts';
import { HEALTH_PATH, HEALTH_TIMEOUT_MS } from './chatgpt-tunnel-constants.ts';

/**
 * What the tunnel program says about its connection to OpenAI. It keeps running and calls itself ready with a
 * key that OpenAI refuses, so only its report of the last request tells whether ChatGPT can reach us.
 */

export type TunnelHealth = Pick<TunnelStatus, 'state' | 'problem'>;

/** The program runs, but has not told yet. */
const STARTING: TunnelHealth = { state: 'starting' };
/** Only this computer's own address: the file is ours, but its text comes from another program. */
const LOCAL_ADDRESS = /^http:\/\/127\.0\.0\.1:\d{1,5}$/u;

const PROBLEM_BY_STATUS: ReadonlyMap<unknown, TunnelProblem> = new Map([
  [HTTP_STATUS.unauthorized, 'key-refused'],
  [HTTP_STATUS.forbidden, 'no-access'],
  [HTTP_STATUS.notFound, 'no-tunnel'],
]);

export function parseTunnelHealth(report: unknown): TunnelHealth {
  if (!isRecord(report)) return STARTING;
  if (report.status === 'ok') return { state: 'connected' };
  if (report.status !== 'degraded') return STARTING;

  const status = isRecord(report.details) ? report.details.http_status : undefined;
  const otherProblem = typeof status === 'number' ? 'service-error' : 'offline';
  return { state: 'failed', problem: PROBLEM_BY_STATUS.get(status) ?? otherProblem };
}

export async function readTunnelHealth(statusFile: string): Promise<TunnelHealth> {
  const address = (await readFile(statusFile, 'utf8').catch(() => '')).trim();
  if (!LOCAL_ADDRESS.test(address)) return STARTING;

  try {
    const response = await fetch(`${address}${HEALTH_PATH}`, {
      signal: AbortSignal.timeout(HEALTH_TIMEOUT_MS),
      redirect: 'error',
    });
    return parseTunnelHealth(await response.json());
  } catch {
    return STARTING;
  }
}
