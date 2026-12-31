import { readFile } from 'node:fs/promises';
import { compareAnswers } from './agent/filter-comparison.ts';
import { isQuestionSet, readAgentQuestions } from './agent/agent-questions.ts';
import type { AgentRun } from './agent/agent-scores.ts';

async function saved(file: string) {
  return JSON.parse(await readFile(file, 'utf8')) as AgentRun[];
}

const [set, before, after] = process.argv.slice(2);

if (!set || !isQuestionSet(set) || !before || !after) {
  throw new Error('Expected basic|deep|hard and two saved answer files');
}

const report = compareAnswers(await readAgentQuestions(set), await saved(before), await saved(after));
console.log(JSON.stringify(report, null, 2));
