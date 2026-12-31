import { execFile } from 'node:child_process';
import { homedir } from 'node:os';
import { promisify } from 'node:util';
import { selectedClaude } from '../../../orchestrator/src/providers/claude-cli-provider/claude-source.ts';
import { defaultProgram } from '../../../orchestrator/src/runtime/program-lookup.ts';

/**
 * The `claude` that the Orchestrator starts for a user who has picked none in Engine. A computer can have several: the one
 * that comes with Claude Desktop goes before the standalone one.
 */
export const claudeProgram = (): Promise<string> =>
  selectedClaude(defaultProgram('claude', { platform: process.platform, home: homedir() }), null);

/** Claude Code has tools, limits and rules of its own, and it updates itself. */
export async function claudeVersion(): Promise<string> {
  const { stdout } = await promisify(execFile)(await claudeProgram(), ['--version']);
  return stdout.trim();
}
