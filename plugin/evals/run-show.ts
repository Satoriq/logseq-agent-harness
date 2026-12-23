/**
 * Shows one attempt of the work evals from start to end: the checks, the cards, what is different in the graph, and
 * the whole chat with every call and its result. For finding out why a task went wrong.
 *
 *   npm run evals:show -- sonnet handover             the first attempt at this task under the label "sonnet"
 *   npm run evals:show -- sonnet handover 3           the third one
 *   npm run evals:show -- sonnet handover --full      without cutting off long results
 */
import { readFile } from 'node:fs/promises';
import { parseArgs } from 'node:util';
import { checkedValue, isLabel } from './option-values.ts';
import { readPracticeNotes } from './practice/practice-notes.ts';
import { formatChatRecord, readChatRecord } from './work/chat-record.ts';
import { readRuns, RUNS_FOLDER } from './work/saved-runs.ts';
import { WORK_ERROR } from './work/work-constants.ts';
import { reportRun } from './work/work-scores.ts';
import { formatAttempt } from './work/work-show.ts';
import { readWorkTasks } from './work/work-tasks.ts';

/** A task can have several chats. More than this many none has. */
const MOST_CHATS = 5;

const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: { full: { type: 'boolean', default: false } },
});
const [label = '', id, attempt = '1'] = positionals;
const { runs } = await readRuns(`work-${checkedValue(label, isLabel, WORK_ERROR.label)}`);
const run = runs.find((candidate) => candidate.id === id && candidate.attempt === Number(attempt));
const task = (await readWorkTasks()).find((candidate) => candidate.id === id);
if (!run || !task) throw new Error(WORK_ERROR.noAttempt);

const notes = await readPracticeNotes();
console.log(formatAttempt(reportRun(task, run, notes), notes));

for (let chat = 1; chat <= MOST_CHATS; chat += 1) {
  const file = new URL(`transcripts/${label}/${id}-${attempt}-${chat}.jsonl`, RUNS_FOLDER);
  const text = await readFile(file, 'utf8').catch(() => null);
  if (text !== null) console.log(`\nCHAT ${chat}\n\n${formatChatRecord(readChatRecord(text), values.full)}`);
}

if (run.error !== null) console.log(`\n${run.error}`);
