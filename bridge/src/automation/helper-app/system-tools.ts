import { execFile, spawn } from 'node:child_process';
import { join } from 'node:path';
import { HELPER_ARGUMENT, HELPER_LIMIT, SYSTEM_TOOL, UNIX_TOOL_PATH } from './helper-app-constants.ts';
import { executableIn } from './helper-paths.ts';
import type { HelperSystem } from './helper-paths.ts';
import type { LaunchHelper, RunTool } from './types.ts';

/** Only what the system tools need. Windows' tools need SystemRoot; the others HOME and the system folders. */
function toolEnvironment(home: string): Record<string, string> {
  const root = process.env.SystemRoot;

  if (process.platform === 'win32' && root) {
    return Object.fromEntries([
      ['SystemRoot', root],
      ['PATH', join(root, 'System32')],
    ]);
  }

  return Object.fromEntries([
    ['HOME', home],
    ['PATH', UNIX_TOOL_PATH],
  ]);
}

export function realRunTool(home: string): RunTool {
  return (program, args) =>
    new Promise((resolve) => {
      execFile(
        program,
        args,
        {
          shell: false,
          windowsHide: true,
          timeout: HELPER_LIMIT.toolTimeoutMs,
          encoding: 'utf8',
          env: toolEnvironment(home),
        },
        (error, stdout, stderr) => resolve({ ok: !error, stdout, stderr: stderr || (error?.message ?? '') }),
      );
    });
}

/** Variables that would turn the helper into plain Node, or load other code into it. */
const UNSAFE_VARIABLE = /^(ELECTRON_|NODE_OPTIONS$)/u;

/**
 * The desktop session's environment without Electron's and Node's switches. The Bridge itself may run on
 * Logseq's Electron with `ELECTRON_RUN_AS_NODE` set, which the helper must never inherit.
 */
export function helperEnvironment(environment: NodeJS.ProcessEnv): Record<string, string> {
  return Object.fromEntries(
    Object.entries(environment).filter(
      (entry): entry is [string, string] => entry[1] !== undefined && !UNSAFE_VARIABLE.test(entry[0]),
    ),
  );
}

/** Electron's always-on-top and window placement work under X11 only; Wayland sessions use XWayland. */
function linuxArguments(environment: NodeJS.ProcessEnv): string[] {
  const isWayland = environment.XDG_SESSION_TYPE === 'wayland' || environment.WAYLAND_DISPLAY !== undefined;
  return isWayland ? [HELPER_ARGUMENT.x11] : [];
}

function startDetached(program: string, args: readonly string[]): void {
  const child = spawn(program, args, {
    stdio: 'ignore',
    detached: true,
    shell: false,
    env: helperEnvironment(process.env),
  });
  // A failed start shows up as a helper that never connects; the supervisor retries.
  child.on('error', () => undefined);
  child.unref();
}

/**
 * Starts the helper detached, so it outlives a Bridge restart. macOS goes through `open`, as the Dock would,
 * so the app is the one asking for the microphone; `-g` keeps it from taking focus.
 */
export function realLaunchHelper(system: HelperSystem): LaunchHelper {
  return (root, background) => {
    const mode = background ? [HELPER_ARGUMENT.background] : [];

    if (system === 'darwin') {
      startDetached(SYSTEM_TOOL.open, ['-g', root, '--args', ...mode]);
      return;
    }

    const linux = system === 'linux' ? linuxArguments(process.env) : [];
    startDetached(executableIn(root, system), [...linux, ...mode]);
  };
}
