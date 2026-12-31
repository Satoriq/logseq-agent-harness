/** The name of the planner's own step in the reply's activity, and the prefix of its calls there. */
export const PLANNER_STEP = 'planner';

/** About 8,000 tokens. A longer plan is cut: the model that works has to read it with every step. */
export const MAX_PLAN_CHARS = 24_000;

export const PLANNER_TEXT = {
  step: (planner: string) => `planning with ${planner}`,
  done: 'plan ready',
  notNeeded: 'no plan needed',
  failedStep: 'stopped',
  failed: (reason: string) => `The plan did not finish (${reason}). This answer goes on without it.`,
  stoppedEarly: 'it was stopped',
  noPlan: 'it returned nothing',
  preview: 'The planner runs before this prompt is sent. Its plan is added then and is not shown here.',
} as const;
