import type { AgentQuestion } from './agent-questions.ts';
import { scoreRun, type AgentRun } from './agent-scores.ts';

function index(runs: AgentRun[]) {
  const records = new Map<string, AgentRun>();

  for (const run of runs) {
    if (run.mode !== 'default') continue;

    const key = JSON.stringify([run.id, run.attempt]);
    if (records.has(key)) throw new Error(`Duplicate answer ${key}`);

    records.set(key, run);
  }

  if (!records.size) throw new Error('No ordinary chat answers');

  return records;
}

function grade(question: AgentQuestion, run: AgentRun) {
  const score = scoreRun(question, run);
  const blocks = new Set(run.reads.filter((read) => read.tool === 'search_knowledge').flatMap((read) => read.uuids));
  return {
    correct: score.isRight,
    facts: score.share,
    leaks: score.leaks.length,
    missing: score.unread.length,
    blocks: blocks.size,
    seconds: run.seconds,
    error: run.error !== null,
  };
}

function summary(rows: ReturnType<typeof grade>[]) {
  const mean = (value: (row: ReturnType<typeof grade>) => number) =>
    rows.reduce((sum, row) => sum + value(row), 0) / rows.length;
  return {
    correct: rows.filter((r) => r.correct).length,
    meanFactScore: mean((r) => r.facts),
    meanMissingEvidence: mean((r) => r.missing),
    meanSearchBlocks: mean((r) => r.blocks),
    meanSeconds: mean((r) => r.seconds),
    errors: rows.filter((r) => r.error).length,
    leaks: rows.filter((r) => r.leaks).length,
  };
}

/** Pair the same ordinary chat question and repetition. Never drop a failed answer. */
export function compareAnswers(questions: AgentQuestion[], before: AgentRun[], after: AgentRun[]) {
  const baseline = index(before);
  const filtered = index(after);
  if (baseline.size !== filtered.size) throw new Error('Incomplete pairs');

  const pairs = Array.from(baseline, ([key, run]) => {
    const other = filtered.get(key);
    const question = questions.find((q) => q.id === run.id);
    if (!other || !question) throw new Error(`Missing question or answer ${key}`);

    return { id: run.id, attempt: run.attempt, left: grade(question, run), right: grade(question, other) };
  });
  return {
    pairs: pairs.length,
    baseline: summary(pairs.map((p) => p.left)),
    filtered: summary(pairs.map((p) => p.right)),
    gains: pairs.filter((p) => !p.left.correct && p.right.correct).map(({ id, attempt }) => ({ id, attempt })),
    losses: pairs.filter((p) => p.left.correct && !p.right.correct).map(({ id, attempt }) => ({ id, attempt })),
  };
}
