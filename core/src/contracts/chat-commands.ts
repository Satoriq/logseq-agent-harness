const MAX_CRITERIA_LENGTH = 1000;
const COMMAND = /^\/(plan|goal)(?:\s+|$)/u;
export type ChatCommand = 'plan' | 'goal';
export const GOAL_PASSES = 5;

export function supportsChatCommands(provider: string): boolean {
  return provider === 'claude' || provider === 'codex';
}

export function chatCommand(text: string): ChatCommand | undefined {
  const name = COMMAND.exec(text.trimStart())?.[1];
  return name === 'plan' || name === 'goal' ? name : undefined;
}

export function withCommand(command: ChatCommand, draft: string): string {
  return `/${command} ${draft.replace(COMMAND, '')}`;
}

export const GOAL_REPORTS = ['Every run', 'Brief updates', 'Final report only'] as const;
export const GOAL_FINISH = ['Full goal verified', 'First milestone verified'] as const;
export type ClaudeGoal = {
  runs: number;
  report: (typeof GOAL_REPORTS)[number];
  finish: (typeof GOAL_FINISH)[number];
  criteria: string;
};

export const DEFAULT_CLAUDE_GOAL: ClaudeGoal = {
  runs: 20,
  report: GOAL_REPORTS[0],
  finish: GOAL_FINISH[0],
  criteria: '',
};

export function readClaudeGoal(value: unknown): ClaudeGoal | undefined {
  if (!value || typeof value !== 'object') return undefined;

  const raw = value as Partial<ClaudeGoal>;
  const { runs, criteria } = raw;
  const report = GOAL_REPORTS.find((item) => item === raw.report);
  const finish = GOAL_FINISH.find((item) => item === raw.finish);
  if (typeof runs !== 'number' || !Number.isSafeInteger(runs) || runs < 1) return undefined;
  if (!report || !finish || typeof criteria !== 'string' || criteria.length > MAX_CRITERIA_LENGTH) return undefined;

  return { runs, report, finish, criteria: criteria.trim() };
}
