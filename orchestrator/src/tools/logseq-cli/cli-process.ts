import { execFile } from 'node:child_process';
import type { ExecFileException } from 'node:child_process';
import { homedir } from 'node:os';
import { toBytes } from '../../../../core/src/shared/units.ts';
import { createLimitedProcessEnvironment } from '../../runtime/process-environment.ts';
import type { CliResult } from './types.ts';
import type { CliProgram } from './windows-launcher.ts';

const MAX_STDOUT_BYTES = toBytes({ mebibytes: 32 });
const MAX_STDERR_CHARS = 8_000;
const LOGSEQ_CLI_PROCESS_ENVIRONMENT_KEYS = ['HOME', 'PATH', 'USER', 'LOGNAME', 'LANG', 'LC_ALL', 'TMPDIR'] as const;
/** System error codes that are safe to log as they are. */
const KNOWN_PROCESS_ERRORS = ['ENOENT', 'EACCES', 'EPERM', 'ERR_CHILD_PROCESS_STDIO_MAXBUFFER'] as const;

type Failure = Pick<CliResult, 'exitCode' | 'stderr' | 'processError'>;

/** Runs the program without a shell. It always resolves: a failed run is a result with `ok: false`. */
export function runCliProgram(
  program: CliProgram,
  commandArguments: readonly string[],
  timeoutMs: number,
): Promise<CliResult> {
  const started = Date.now();
  return new Promise((resolve) => {
    execFile(
      program.file,
      [...program.fixedArguments, ...commandArguments],
      {
        // Plugin builds replace the running Orchestrator's working directory.
        cwd: homedir(),
        shell: false,
        windowsHide: true,
        timeout: timeoutMs,
        maxBuffer: MAX_STDOUT_BYTES,
        env: createLimitedProcessEnvironment(LOGSEQ_CLI_PROCESS_ENVIRONMENT_KEYS, program.environment),
        encoding: 'utf8',
      },
      (error, stdout, stderr) => {
        const outcome = error ? readFailure(error, stderr, timeoutMs) : { exitCode: 0, stderr };
        resolve({
          ...outcome,
          stderr: outcome.stderr.slice(0, MAX_STDERR_CHARS),
          ok: outcome.exitCode === 0,
          json: parseOutput(stdout),
          stdout,
          durationMs: Date.now() - started,
        });
      },
    );
  });
}

/** A number is the program's own exit code. Anything else is a failed start or our timeout. */
function readFailure(error: ExecFileException, stderr: string, timeoutMs: number): Failure {
  if (typeof error.code === 'number') return { exitCode: error.code, stderr };

  const reason = error.killed ? `timed out after ${timeoutMs} ms` : error.message;
  return {
    exitCode: -1,
    stderr: `${reason}\n${stderr}`,
    processError: KNOWN_PROCESS_ERRORS.find((code) => code === error.code) ?? 'process-error',
  };
}

function parseOutput(stdout: string): unknown {
  try {
    return JSON.parse(stdout) as unknown;
  } catch {
    return null;
  }
}
