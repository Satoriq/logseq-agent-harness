/**
 * Asks Claude questions whose answers are behind links and backlinks, and checks the answers. Each question is asked
 * in two modes: as in every chat, and with a Kraken run before it.
 *
 * It starts a second Orchestrator that can only read the example graph. This uses your Claude plan.
 *
 *   npm run evals:agent                          the hard questions in both modes
 *   npm run evals:agent -- --set=basic           the easier questions, to see quickly whether something broke
 *   npm run evals:agent -- --repeat=3            ask each one three times, because one answer can be luck
 *   npm run evals:agent -- --mode=kraken         one mode: default or kraken
 *   npm run evals:agent -- --only=open,loan      some kinds of question, or some question ids
 *   npm run evals:agent -- --model=opus          another Claude model (sonnet when left out)
 *   npm run evals:agent -- --continue            keep the saved answers, ask only what is missing
 *   npm run evals:agent -- --plan-limit=95       start no question once 95 % of the plan is used (90 when left out)
 *   npm run evals:agent -- --report              only score the saved answers again, without Claude
 *   npm run evals:agent -- --save                keep the result as the new baseline
 */
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { AGENT_ERROR, AGENT_TEXT, CHATS_AT_ONCE, FULL_PLAN } from './agent/agent-constants.ts';
import { readAgentOptions } from './agent/agent-options.ts';
import type { AgentOptions } from './agent/agent-options.ts';
import { readAgentQuestions } from './agent/agent-questions.ts';
import {
  formatAgentChanges,
  formatAgentProblems,
  formatKinds,
  formatMeasures,
  formatModeChange,
  formatPlan,
  formatReplies,
  formatSearchShare,
  toAgentBaseline,
} from './agent/agent-report.ts';
import type { AgentBaseline, AgentReport } from './agent/agent-report.ts';
import { scoreRun } from './agent/agent-scores.ts';
import type { AgentRun } from './agent/agent-scores.ts';
import { EvalOrchestrator, readOnlySetup } from './agent/eval-orchestrator.ts';
import { EvalPanel } from './agent/eval-panel.ts';
import type { AgentModel, AgentTask } from './agent/eval-panel.ts';
import { readDeepNotes } from './deep-notes.ts';
import { readEvalNotes, readLinkedNotes } from './eval-notes.ts';
import { buildSearch, openSearchParts } from './eval-search.ts';
import type { SearchModelName } from './eval-search.ts';
import { MAIN_LANGUAGE } from './evals-constants.ts';
import { LogseqApp } from './logseq-app.ts';

const RUNS_FOLDER = new URL('./.runs/', import.meta.url);

type RunPlan = {
  planLimit: number;
  tasks: AgentTask[];
  model: AgentModel;
  search: SearchModelName;
  keep: (runs: AgentRun[]) => Promise<void>;
};

async function readJson<Value>(file: URL): Promise<Value | null> {
  return readFile(file, 'utf8').then(
    (text) => JSON.parse(text) as Value,
    () => null,
  );
}

/** Asks the tasks, several at a time, until all are done or the plan is nearly used up. */
async function askAll(panel: EvalPanel, { tasks, model, planLimit, keep }: RunPlan): Promise<AgentRun[]> {
  const waiting = [...tasks];
  const runs: AgentRun[] = [];

  const askWaiting = async (): Promise<void> => {
    for (let task = waiting.shift(); task && panel.planUsed < planLimit; task = waiting.shift()) {
      const run = await panel.ask(task, model);
      // Cut off by the plan's limit: that says nothing about the answer, and --continue asks it again.
      if (run.error !== null && panel.planUsed >= 1) break;

      runs.push(run);
      await keep(runs);
      const { isRight, share, linkReads, textReads, seconds } = scoreRun(task.question, run);
      const verdict = isRight ? 'right' : `${Math.round(share * FULL_PLAN)} %`;
      console.log(
        `${runs.length}/${tasks.length} ${verdict} ${run.id} (${run.mode}), ${linkReads + textReads} reads, ${seconds} s`,
      );
    }
  };

  await Promise.all(Array.from({ length: CHATS_AT_ONCE }, askWaiting));

  if (panel.plan) console.log(formatPlan(panel.plan));
  if (runs.length < tasks.length) console.log(AGENT_TEXT.stopped);

  return runs;
}

async function askClaude(plan: RunPlan): Promise<AgentRun[]> {
  const app = await LogseqApp.connect();

  try {
    const place = await app.evalGraphPlace();
    const parts = await openSearchParts(app, plan.search);
    // All the English example notes, as the rest of a real graph would be there too.
    const notes = await Promise.all([readEvalNotes(), readLinkedNotes(), readDeepNotes()]);
    const pages = notes.flatMap((each) => each.pages).filter(({ language }) => language === MAIN_LANGUAGE);
    const { rag } = await buildSearch(parts, pages);
    // The vectors are kept even when the chats are cut off.
    await parts.vectors.close();
    const orchestrator = await EvalOrchestrator.start(readOnlySetup(place));
    const panel = new EvalPanel(orchestrator, rag);

    try {
      return await askAll(panel, plan);
    } finally {
      panel.close();
      await orchestrator.stop();
      await parts.vectors.close();
    }
  } finally {
    app.close();
  }
}

const isSame = (run: AgentRun, { question, mode, attempt }: AgentTask): boolean =>
  run.id === question.id && run.mode === mode && run.attempt === attempt;

async function collectRuns(
  tasks: AgentTask[],
  { model, search, planLimit, ...options }: AgentOptions,
): Promise<AgentRun[]> {
  const file = new URL(`agent-${options.set}-${model.model}.json`, RUNS_FOLDER);
  const saved = (await readJson<AgentRun[]>(file)) ?? [];
  const wanted = saved.filter((run) => tasks.some((task) => isSame(run, task)));

  if (options.report) {
    if (wanted.length === 0) throw new Error(AGENT_ERROR.noSavedRuns);

    return wanted;
  }

  const kept = options.continue ? wanted.filter(({ error }) => error === null) : [];
  const missing = tasks.filter((task) => !kept.some((run) => isSame(run, task)));
  const others = saved.filter((run) => !missing.some((task) => isSame(run, task)));
  await mkdir(RUNS_FOLDER, { recursive: true });
  const keep = (runs: AgentRun[]): Promise<void> => writeFile(file, JSON.stringify([...others, ...runs], null, 2));
  return missing.length === 0
    ? kept
    : [...kept, ...(await askClaude({ tasks: missing, planLimit, model, search, keep }))];
}

function printReports(reports: readonly AgentReport[], baseline: AgentBaseline | null): void {
  const isOneQuestion = new Set(reports.map(({ score }) => score.id)).size === 1;
  const sections = [
    isOneQuestion ? formatReplies(reports) : formatAgentProblems(reports),
    formatKinds(reports),
    formatMeasures(reports),
    formatSearchShare(reports),
    formatModeChange(reports),
    baseline ? formatAgentChanges(reports, baseline) : '',
  ];
  console.log(`\n${sections.filter((section) => section !== '').join('\n\n')}`);
}

const options = readAgentOptions(process.argv.slice(2));
const { only, set, repeat } = options;
const questions = (await readAgentQuestions(set)).filter(
  ({ id, kind }) => only === undefined || only.includes(id) || only.includes(kind),
);
if (questions.length === 0) throw new Error(AGENT_ERROR.noQuestion);

// Every question once before any is asked again: a run that is cut off still has an answer to each.
const tasks = Array.from({ length: repeat }, (_, index) => index + 1).flatMap((attempt) =>
  questions.flatMap((question) => options.modes.map((mode) => ({ question, mode, attempt }))),
);
const runs = await collectRuns(tasks, options);
const reports = tasks.flatMap((task) => {
  const run = runs.find((candidate) => isSame(candidate, task));
  return run ? [{ question: task.question, run, score: scoreRun(task.question, run) }] : [];
});
const baselineFile = new URL(`./baselines/agent-${set}-${options.model.model}.json`, import.meta.url);
printReports(reports, await readJson<AgentBaseline>(baselineFile));
if (options.save && reports.length < tasks.length) throw new Error(AGENT_ERROR.notComplete);
if (options.save) await writeFile(baselineFile, `${JSON.stringify(toAgentBaseline(reports), null, 2)}\n`);
if (reports.some(({ score }) => score.leaks.length > 0)) process.exitCode = 1;
