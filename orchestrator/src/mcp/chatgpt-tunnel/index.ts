import { createLimitedProcessEnvironment } from '../../runtime/process-environment.ts';
import {
  FIRST_POLL_VARIABLE,
  FIRST_POLL_WAIT,
  TUNNEL_ENVIRONMENT_KEYS,
  TUNNEL_KEY_VARIABLE,
  TUNNEL_STATUS_ADDRESS,
} from './chatgpt-tunnel-constants.ts';

/**
 * ChatGPT's site can't reach 127.0.0.1. OpenAI's tunnel program connects outwards from this computer and starts
 * our stdio adapter for the calls that come back, so the Orchestrator keeps listening on loopback only.
 */

const QUOTED_SPECIAL = /["\\]/gu;

export type TunnelOptions = {
  tunnelId: string;
  key: string;
  /** The words that start our stdio adapter. */
  adapter: readonly string[];
  /** For a runtime that needs a variable to act as Node. The adapter inherits it from the tunnel program. */
  runtimeEnvironment?: Record<string, string>;
  /** The program writes the address of its status page here. */
  statusFile: string;
};

/**
 * One line for `--mcp.command`. The program splits it by its own rules, without a shell: inside double quotes only
 * a backslash is special, on Windows too.
 */
export function adapterLine(words: readonly string[]): string {
  return words.map((word) => `"${word.replace(QUOTED_SPECIAL, '\\$&')}"`).join(' ');
}

export function tunnelArguments({
  tunnelId,
  adapter,
  statusFile,
}: Pick<TunnelOptions, 'tunnelId' | 'adapter' | 'statusFile'>): string[] {
  return [
    'run',
    `--control-plane.tunnel-id=${tunnelId}`,
    `--mcp.command=${adapterLine(adapter)}`,
    `--health.listen-addr=${TUNNEL_STATUS_ADDRESS}`,
    `--health.url-file=${statusFile}`,
  ];
}

export function tunnelEnvironment({
  key,
  runtimeEnvironment = {},
}: Pick<TunnelOptions, 'key' | 'runtimeEnvironment'>): NodeJS.ProcessEnv {
  return createLimitedProcessEnvironment(TUNNEL_ENVIRONMENT_KEYS, {
    ...runtimeEnvironment,
    [TUNNEL_KEY_VARIABLE]: key,
    [FIRST_POLL_VARIABLE]: FIRST_POLL_WAIT,
  });
}
