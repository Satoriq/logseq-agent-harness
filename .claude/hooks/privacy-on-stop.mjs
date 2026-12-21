/**
 * Claude Code `Stop` hook: checks that a change can't let private notes reach a model that may not read them.
 *
 * - Runs only when code that notes can pass through, or a privacy test, changed since the last pass.
 * - Runs the privacy tests (`npm run test:privacy`) and sends failures back to Claude.
 * - Tests know only the leaks somebody thought of, so changed source is also sent back once for Claude to trace.
 * - Asks for that review, and sends failures back, once per turn, so it never loops. If the tests still fail after
 *   that, the user gets a warning and the same files are checked again next time.
 */
import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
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

const STATE_FILE = 'privacy-last-pass.json';
const PRIVACY_SCRIPT = 'test:privacy';
const REVIEWED_SOURCE = /^(?:core\/src|bridge\/(?:src|bin|prompts)|plugin\/src|helper\/src)\//;
const PRESENTATION_ONLY = /\.css$|^plugin\/src\/(?:styles|shared\/icon-library)\//;
/** A weakened test or a shorter list of tests must not pass unseen. */
const PRIVACY_CHECKS = /^(?:docs\/check-privacy\.mjs|package\.json|(?:bridge|plugin)\/test\/.+\.(?:ts|mjs))$/;
const MAX_LISTED_FILES = 40;

const isReviewedSource = (path) => REVIEWED_SOURCE.test(path) && !PRESENTATION_ONLY.test(path);

/** Each watched file's content hash, by path. */
function takeSnapshot() {
  const paths = listProjectFiles().filter((path) => isReviewedSource(path) || PRIVACY_CHECKS.test(path));
  const present = paths.filter((path) => existsSync(join(PROJECT_ROOT, path)));
  return Object.fromEntries(
    present.map((path) => [
      path,
      createHash('sha256')
        .update(readFileSync(join(PROJECT_ROOT, path)))
        .digest('hex'),
    ]),
  );
}

/** Edited, new and deleted files. */
function changedFiles(before, after) {
  return [...new Set([...Object.keys(before), ...Object.keys(after)])]
    .filter((path) => before[path] !== after[path])
    .sort();
}

/** `files` as of the last pass, and whether a review was asked for since. Null when there is none, or it is damaged. */
function readSavedState() {
  try {
    return JSON.parse(readState(STATE_FILE) ?? 'null');
  } catch {
    return null;
  }
}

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
    'Privacy review: these files changed since the last privacy check. Look at your changes to them (skip files another',
    'session changed) and trace where note text, titles, properties, chat text or model output can now go.',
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

const { stop_hook_active: wasSentBack } = readHookInput();

const missingFolder = findMissingDependencyFolder();
if (missingFolder) finish({ systemMessage: `Privacy check skipped: ${missingFolder} is not installed.` });

const files = takeSnapshot();
const saved = readSavedState();
// Without an earlier pass nothing says what changed, so the first run only tests and sets the starting point.
const changed = saved ? changedFiles(saved.files, files) : [];
if (saved && changed.length === 0) finish();

const { hasFailed, output } = await runScript(PRIVACY_SCRIPT, { keepsEnd: true });

const sourceFiles = changed.filter(isReviewedSource);
// Another hook may have sent Claude back, so being sent back does not mean this review was asked for.
const wasReviewed = wasSentBack === true && saved?.isReviewRequested === true;
const needsReview = sourceFiles.length > 0 && !wasReviewed;
const reports = [
  ...(hasFailed && (!wasSentBack || needsReview) ? [failureReport(output)] : []),
  ...(needsReview ? [reviewRequest(sourceFiles)] : []),
];

if (reports.length > 0) {
  if (saved) saveState(STATE_FILE, JSON.stringify({ ...saved, isReviewRequested: needsReview || wasReviewed }));
  finish({ decision: 'block', reason: reports.join('\n\n') });
}

if (hasFailed) finish({ systemMessage: `Privacy tests still fail. Run npm run ${PRIVACY_SCRIPT} before using this.` });

saveState(STATE_FILE, JSON.stringify({ files, isReviewRequested: false }));
finish();
