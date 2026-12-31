/**
 * Which project files this session changed since its last check. Several sessions edit one checkout, so a changed file
 * alone does not say whose it is: it is this session's when it last changed while one of its tool calls ran. When calls
 * of several sessions ran then, it belongs to the one that names the file. If none does, each of them checks it.
 */
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { basename, dirname, join } from 'node:path';
import { createStampCheck } from './build-stamp.mjs';
import { PROJECT_ROOT, readState, saveState } from './hook-tools.mjs';

/** These go on after their call returned and can be resumed later, so any later change can be theirs. */
const BACKGROUND_TOOLS = new Set(['Agent', 'Task', 'Workflow']);
const TASK_NOTIFICATION = 'task-notification';
const NOTIFIED_CALL_ID = /<tool-use-id>([^<]+)<\/tool-use-id>/;
const MAX_REMEMBERED_SESSIONS = 50;

function parseLine(line) {
  try {
    return JSON.parse(line);
  } catch {
    return null;
  }
}

/** A background command ends with a notification, not with its result. Only Claude Code sets `origin`. */
function endNotifiedCommand(entry, calls, time) {
  const content = entry?.message?.content;
  if (entry?.origin?.kind !== TASK_NOTIFICATION || typeof content !== 'string') return;

  const call = calls.get(NOTIFIED_CALL_ID.exec(content)?.[1]);
  if (call && !call.canResume) call.end = time;
}

/** When each tool call of the session ran, and its input. A call that has not ended yet has no end. */
function readToolCalls(transcriptPath) {
  const calls = new Map();
  for (const line of readFileSync(transcriptPath, 'utf8').split('\n')) {
    const entry = parseLine(line);
    const content = entry?.message?.content;
    const time = Date.parse(entry?.timestamp);
    // Some lines repeat earlier calls and have no time.
    if (Number.isNaN(time)) continue;

    endNotifiedCommand(entry, calls, time);
    if (!Array.isArray(content)) continue;

    for (const block of content) {
      if (block.type === 'tool_use') {
        const canResume = BACKGROUND_TOOLS.has(block.name);
        const staysOpen = canResume || block.input?.run_in_background === true;
        calls.set(block.id, { start: time, end: Infinity, canResume, staysOpen, input: JSON.stringify(block.input) });
      }
      const call = block.type === 'tool_result' ? calls.get(block.tool_use_id) : undefined;
      if (call && !call.staysOpen) call.end = time;
    }
  }
  return [...calls.values()];
}

/** For a deleted file, when its folder last changed. */
function lastChangeTime(path) {
  const fullPath = join(PROJECT_ROOT, path);
  const stats =
    statSync(fullPath, { throwIfNoEntry: false }) ?? statSync(dirname(fullPath), { throwIfNoEntry: false });
  return stats?.ctimeMs ?? 0;
}

function readCheckTimes(stateFile) {
  try {
    return JSON.parse(readState(stateFile) ?? '{}');
  } catch {
    return {};
  }
}

/**
 * The finished tool calls of the other sessions in this checkout that were active since `time`. An interrupted call
 * never gets an end, and would claim every later change to the files it names.
 */
function readOtherSessionsCalls(transcriptPath, time) {
  const folder = dirname(transcriptPath);
  return readdirSync(folder)
    .filter((name) => name.endsWith('.jsonl') && name !== basename(transcriptPath))
    .map((name) => join(folder, name))
    .filter((path) => (statSync(path, { throwIfNoEntry: false })?.mtimeMs ?? 0) >= time)
    .flatMap((path) => readToolCalls(path))
    .filter(({ end }) => end !== Infinity);
}

const wasRunning = ({ start, end }, time) => time >= start && time <= end;

/** With its folder: many files are called `index.ts`. */
const namesFile = ({ input }, path) => input?.includes(join(basename(dirname(path)), basename(path))) === true;

/** Without the files that only another session's running call names. */
function dropOtherSessionsFiles(changes, calls, transcriptPath) {
  if (changes.length === 0) return changes;

  const isNamed = (candidates, { path, time }) =>
    candidates.some((call) => wasRunning(call, time) && namesFile(call, path));
  try {
    const otherCalls = readOtherSessionsCalls(transcriptPath, Math.min(...changes.map(({ time }) => time)));
    return changes.filter((change) => isNamed(calls, change) || !isNamed(otherCalls, change));
  } catch {
    return changes;
  }
}

/** Those of `paths` that this session changed since its last check. All of them when the transcript can't be read. */
export function findSessionChanges({ session_id: sessionId, transcript_path: transcriptPath }, paths, stateFile) {
  let calls;
  try {
    calls = readToolCalls(transcriptPath);
  } catch {
    return paths;
  }
  const lastCheck = readCheckTimes(stateFile)[sessionId] ?? 0;
  const isBuildStamp = createStampCheck();
  const changes = paths
    .map((path) => ({ path, time: lastChangeTime(path) }))
    .filter(({ path, time }) => time > lastCheck && !isBuildStamp(path, time))
    .filter(({ time }) => calls.some((call) => wasRunning(call, time)));
  return dropOtherSessionsFiles(changes, calls, transcriptPath).map(({ path }) => path);
}

/** `startedAt` is from before the check read any file, so an edit made during it counts as new. */
export function saveSessionCheck({ session_id: sessionId }, startedAt, stateFile) {
  if (!sessionId) return;

  const times = { ...readCheckTimes(stateFile), [sessionId]: startedAt };
  const newest = Object.entries(times)
    .sort(([, first], [, second]) => second - first)
    .slice(0, MAX_REMEMBERED_SESSIONS);
  saveState(stateFile, JSON.stringify(Object.fromEntries(newest)));
}
