import type { AgentRead, AgentStep } from '../agent/agent-scores.ts';
import type { PanelCard } from '../practice/practice-panel.ts';
import type { StateChanges } from './state-changes.ts';

/** One task done once: everything the scores need, so that they can be worked out again without a model. */
export type WorkRun = {
  id: string;
  /** Stands for everything that the task sent. An attempt with other messages is no attempt at this task. */
  input: string;
  /** 1 for the first time that this task was done, 2 for the second. */
  attempt: number;
  /** One for each message of the task. */
  replies: string[];
  /** Why this attempt says nothing about the assistant, such as a lost connection. Null when it counts. */
  error: string | null;
  steps: AgentStep[];
  reads: AgentRead[];
  cards: PanelCard[];
  /** What is different in the graph since the start. */
  changes: StateChanges;
  /** How often the user had to say "yes, do it" before anything happened. */
  nudges: number;
  /** The assistant was at work, but its answer took too long, so the user stopped it. */
  isCutOff: boolean;
  seconds: number;
  usage: Record<string, number>;
  /** The full names of the models that answered. */
  models: string[];
};
