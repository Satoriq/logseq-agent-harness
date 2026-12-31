/**
 * Claude Code `Stop` hook: runs the root quality gates before Claude finishes, and sends failures back to it.
 *
 * - Runs only when this session changed a file since its own last check, so a question-only turn costs nothing, also
 *   while other sessions edit.
 * - Skips the run when no file at all changed since the last one, also when that one failed.
 * - All sessions share the last result. Each is sent back with its failures once, then only the user is told.
 * - Runs all three gates, not `npm run verify`, which stops at the first failure: Claude sees every error at once.
 * - Sends Claude back once per turn. If the gates still fail after that, the turn ends with a warning for the user,
 *   so errors that Claude can't fix (such as another session's half-finished edit) never cause a loop.
 * - Then rebuilds the plugin and the Orchestrator when this session changed their code (`rebuild.mjs`). Lint and format errors
 *   don't stop the build, type errors do.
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
import { rebuildAfterChanges } from './rebuild.mjs';
import { findSessionChanges, saveSessionCheck } from './session-changes.mjs';

const TYPECHECK = 'typecheck';
const GATES = ['lint', 'format:check', TYPECHECK];
const STATE_FILE = 'verify-last-run.json';
const CHECKS_FILE = 'verify-session-checks.json';

/** Changes whenever a tracked or new file is edited, added or deleted. Git-ignored files don't count. */
function workingTreeFingerprint() {
  const hash = createHash('sha256');
  for (const path of listProjectFiles()) {
    const stats = statSync(join(PROJECT_ROOT, path), { throwIfNoEntry: false });
    hash.update(`${path}\0${stats ? `${stats.size}:${stats.mtimeMs}` : 'deleted'}\0`);
  }
  return hash.digest('hex');
}

/** The result for exactly these files, or null. `toldSessions` were already sent back with its failures. */
function readLastRun(fingerprint) {
  try {
    const run = JSON.parse(readState(STATE_FILE) ?? 'null');
    return run?.fingerprint === fingerprint ? run : null;
  } catch {
    return null;
  }
}

async function runGates(fingerprint) {
  const results = await Promise.all(GATES.map((gate) => runScript(gate)));
  const run = { fingerprint, failures: results.filter(({ hasFailed }) => hasFailed), toldSessions: [] };
  // A file edited during the run can be in one gate's result and not in another's, so that result is not kept.
  if (workingTreeFingerprint() === fingerprint) saveState(STATE_FILE, JSON.stringify(run));
  return run;
}

function failureReport(failures) {
  return [
    'The quality gates fail. Fix the errors your changes caused, following docs/CODE-STANDARDS.md. Do not add lint',
    'suppressions. If an error is in code you did not touch, another session may be editing it: leave it and tell the user.',
    ...failures.map(({ script, output }) => `\n## npm run ${script}\n${output}`),
  ].join('\n');
}

/** The hook's answer about the gates, or null when there is nothing to say. */
async function checkGates(hookInput) {
  const startedAt = Date.now();
  if (findSessionChanges(hookInput, listProjectFiles(), CHECKS_FILE).length === 0) return null;

  const fingerprint = workingTreeFingerprint();
  const run = readLastRun(fingerprint) ?? (await runGates(fingerprint));
  saveSessionCheck(hookInput, startedAt, CHECKS_FILE);
  const { failures, toldSessions } = run;
  if (failures.length === 0) return null;

  const { session_id: sessionId, stop_hook_active: wasSentBack } = hookInput;
  if (wasSentBack || toldSessions.includes(sessionId)) {
    const failedGates = failures.map(({ script }) => script).join(', ');
    return { systemMessage: `Quality gates still fail: ${failedGates}. Run npm run verify.` };
  }

  if (sessionId && readLastRun(fingerprint)) {
    saveState(STATE_FILE, JSON.stringify({ ...run, toldSessions: [...toldSessions, sessionId] }));
  }
  return { decision: 'block', reason: failureReport(failures) };
}

async function passesTypecheck() {
  const lastRun = readLastRun(workingTreeFingerprint());
  if (lastRun) return !lastRun.failures.some(({ script }) => script === TYPECHECK);

  return !(await runScript(TYPECHECK)).hasFailed;
}

const hookInput = readHookInput();

const missingFolder = findMissingDependencyFolder();
if (missingFolder) finish({ systemMessage: `Quality gates skipped: ${missingFolder} is not installed.` });

const gateResult = await checkGates(hookInput);
// Claude goes on to fix the errors, so the build waits for the end of that work.
if (gateResult?.decision) finish(gateResult);

const buildMessage = await rebuildAfterChanges(hookInput, passesTypecheck);
const messages = [gateResult?.systemMessage, buildMessage].filter(Boolean);
finish(messages.length > 0 ? { systemMessage: messages.join('\n') } : undefined);
