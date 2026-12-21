/**
 * Claude Code `Stop` hook: runs the root quality gates before Claude finishes, and sends failures back to it.
 *
 * - Skips the run when no file changed since the gates last passed, so a question-only turn costs nothing.
 * - Runs all three gates, not `npm run verify`, which stops at the first failure: Claude sees every error at once.
 * - Sends Claude back once per turn. If the gates still fail after that, the turn ends with a warning for the user,
 *   so errors that Claude can't fix (such as another session's half-finished edit) never cause a loop.
 */
import { createHash } from 'node:crypto';
import { statSync } from 'node:fs';
import { join } from 'node:path';
import {
  findMissingDependencyFolder,
  finish,
  listProjectFiles,
  PROJECT_ROOT,
  readHookInput,
  readState,
  runScript,
  saveState,
} from './hook-tools.mjs';

const GATES = ['lint', 'format:check', 'typecheck'];
const STATE_FILE = 'verify-last-pass';

/** Changes whenever a tracked or new file is edited, added or deleted. Git-ignored files don't count. */
function workingTreeFingerprint() {
  const hash = createHash('sha256');
  for (const path of listProjectFiles()) {
    const stats = statSync(join(PROJECT_ROOT, path), { throwIfNoEntry: false });
    hash.update(`${path}\0${stats ? `${stats.size}:${stats.mtimeMs}` : 'deleted'}\0`);
  }
  return hash.digest('hex');
}

function failureReport(failures) {
  return [
    'The quality gates fail. Fix the errors your changes caused, following docs/CODE-STANDARDS.md. Do not add lint',
    'suppressions. If an error is in code you did not touch, another session may be editing it: leave it and tell the user.',
    ...failures.map(({ script, output }) => `\n## npm run ${script}\n${output}`),
  ].join('\n');
}

const hookInput = readHookInput();

const missingFolder = findMissingDependencyFolder();
if (missingFolder) finish({ systemMessage: `Quality gates skipped: ${missingFolder} is not installed.` });

const fingerprint = workingTreeFingerprint();
if (readState(STATE_FILE) === fingerprint) finish();

const failures = (await Promise.all(GATES.map((gate) => runScript(gate)))).filter(({ hasFailed }) => hasFailed);
if (failures.length === 0) {
  saveState(STATE_FILE, fingerprint);
  finish();
}

const failedGates = failures.map(({ script }) => script).join(', ');
if (hookInput.stop_hook_active) finish({ systemMessage: `Quality gates still fail: ${failedGates}. Run npm run verify.` });
finish({ decision: 'block', reason: failureReport(failures) });
