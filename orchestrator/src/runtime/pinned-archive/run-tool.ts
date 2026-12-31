import { execFile } from 'node:child_process';
import { join } from 'node:path';
import { ARCHIVE_TEXT, TOOL_TIMEOUT_MS, UNIX_TOOL_PATH } from './pinned-archive-constants.ts';
import type { RunTool } from './types.ts';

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
        { shell: false, windowsHide: true, timeout: TOOL_TIMEOUT_MS, encoding: 'utf8', env: toolEnvironment(home) },
        (error, stdout, stderr) => resolve({ ok: !error, stdout, stderr: stderr || (error?.message ?? '') }),
      );
    });
}

export async function runOrThrow(runTool: RunTool, program: string, args: readonly string[]): Promise<void> {
  const run = await runTool(program, args);
  if (!run.ok) throw new Error(ARCHIVE_TEXT.toolFailed(program, run.stderr.trim().split('\n').at(-1) ?? ''));
}
