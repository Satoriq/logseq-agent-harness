export const GOAL_TEXT = {
  separator: '\n\n',
  resume:
    'Continue the same goal from the last verified step. Check prior changes before acting. No new permissions are granted.',
  run: (pass: number, limit: number) => `Goal run ${pass} of ${limit}`,
  paused: (limit: number) =>
    `\n\nGoal paused after ${limit} ${limit === 1 ? 'run' : 'runs'}. Send /goal with the remaining task to continue.`,
};
