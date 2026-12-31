/**
 * Claude Code `Stop` hook: checks that a change can't let private notes reach a model that may not read them.
 *
 * - Runs only when this session changed code that notes can pass through, or a privacy test, since its own last check.
 *   Another session's edits are that session's to check, and an earlier failure alone gives nothing new to test.
 * - Runs the privacy tests (`npm run test:privacy`) and sends failures back to Claude.
 * - Tests know only the leaks somebody thought of, so changed source is also sent back once for Claude to trace.
 * - Asks for that review, and sends failures back, once per turn, so it never loops. If the tests still fail after
 *   Claude's fix, the user gets a warning.
 */
import { findMissingDependencyFolder, finish, listProjectFiles, readHookInput, runScript } from './hook-tools.mjs';
import { findSessionChanges, saveSessionCheck } from './session-changes.mjs';

const CHECKS_FILE = 'privacy-session-checks.json';
const PRIVACY_SCRIPT = 'test:privacy';
const REVIEWED_SOURCE = /^(?:core\/src|orchestrator\/(?:src|bin|prompts)|plugin\/src|helper\/src)\//;
const PRESENTATION_ONLY = /\.css$|^plugin\/src\/(?:styles|shared\/icon-library)\//;
/** A weakened test or a shorter list of tests must not pass unseen. */
const PRIVACY_CHECKS = /^(?:docs\/check-privacy\.mjs|package\.json|(?:orchestrator|plugin)\/test\/.+\.(?:ts|mjs))$/;
const MAX_LISTED_FILES = 40;

const isReviewedSource = (path) => REVIEWED_SOURCE.test(path) && !PRESENTATION_ONLY.test(path);

function failureReport(output) {
  return [
    'The privacy tests fail. Fix the code, never the test: a check may change only when the user asked for a different',
    'privacy rule. If the failure is in code you did not touch, another session may be editing it: leave it and tell the',
    `user.\n\n## npm run ${PRIVACY_SCRIPT}\n${output}`,
  ].join('\n');
}

function reviewRequest(files) {
  const listed = files.slice(0, MAX_LISTED_FILES).map((path) => `- ${path}`);
  const unlisted = files.length - listed.length;
  return [
    'Privacy review: you changed these files since your last privacy check. Look at your changes to them (skip what',
    'another session changed) and trace where note text, titles, properties, chat text or model output can now go.',
    '',
    '1. Can anything local-only, `#private`, `ai-access:: none` or on a deny list reach a cloud model, a connected app,',
    '   a page those can read, a log, an error message or the network?',
    "2. Is model output treated as a copy of the model's input? Who reads it decides what the model may read.",
    '3. Are locality labels, share answers and banned-word reviews kept wherever text is copied, summarized or cached?',
    '4. Does it fail closed on a missing policy, an unknown audience, a graph switch or a stale preview?',
    '5. Is the rule enforced in code, not only in a prompt or in the panel?',
    '',
    'Fix any leak. For a new path from notes to a model, add a check to docs/check-privacy.mjs. Then tell the user the',
    'result in one or two sentences. If your changes touch no such path, say just that.',
    '',
    ...listed,
    ...(unlisted > 0 ? [`- and ${unlisted} more`] : []),
  ].join('\n');
}

const hookInput = readHookInput();

const missingFolder = findMissingDependencyFolder();
if (missingFolder) finish({ systemMessage: `Privacy check skipped: ${missingFolder} is not installed.` });

const startedAt = Date.now();
const watched = listProjectFiles().filter((path) => isReviewedSource(path) || PRIVACY_CHECKS.test(path));
const changed = findSessionChanges(hookInput, watched, CHECKS_FILE);
if (changed.length === 0) finish();

const { hasFailed, output } = await runScript(PRIVACY_SCRIPT, { keepsEnd: true });
saveSessionCheck(hookInput, startedAt, CHECKS_FILE);

// All `Stop` hooks run together, so whichever of them sent Claude back, this one asked for its review then.
if (hookInput.stop_hook_active) {
  const warning = `Privacy tests still fail. Run npm run ${PRIVACY_SCRIPT} before using this.`;
  finish(hasFailed ? { systemMessage: warning } : undefined);
}

const sourceFiles = changed.filter(isReviewedSource);
const reports = [
  ...(hasFailed ? [failureReport(output)] : []),
  ...(sourceFiles.length > 0 ? [reviewRequest(sourceFiles)] : []),
];
finish(reports.length > 0 ? { decision: 'block', reason: reports.join('\n\n') } : undefined);
