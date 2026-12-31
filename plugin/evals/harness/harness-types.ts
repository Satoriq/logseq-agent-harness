import type { HarnessLab } from './harness-lab.ts';

/** One thing that has to be true of the program around the model, whatever the model does. */
export type HarnessCheck = {
  id: string;
  /** What has to be true, in one sentence for the report. */
  says: string;
  /** It measures how long something takes, so nothing else may run next to it. */
  isTimed?: boolean;
  /** It goes through very many notes, and gets more time for that than others. */
  isLong?: boolean;
  /** More for the config.json of the Orchestrator, which the user can write by hand. */
  config?: Record<string, unknown>;
  /** Null when it is true, or what happened instead. */
  run: (lab: HarnessLab) => Promise<string | null>;
};

export type HarnessGroup = { name: string; checks: readonly HarnessCheck[] };
