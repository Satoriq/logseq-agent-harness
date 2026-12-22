import type { DecisionSummary, ProjectOverview } from '../../../../core/src/projects/project-overview.ts';

export type NewerNote = { uuid: string; text: string; day: string };

/** Reads for the user only. Nothing of it goes to a model. */
export type ProjectReviewPort = {
  overview: (project: string) => Promise<ProjectOverview>;
  /** Marks the pages that only a private heading links to as private too. */
  markPrivate?: (project: string) => Promise<unknown>;
  /** Notes of the project about the same thing, written after the decision. Null without a note index. */
  newerNotes: (project: string, decision: DecisionSummary) => Promise<NewerNote[] | null>;
};
