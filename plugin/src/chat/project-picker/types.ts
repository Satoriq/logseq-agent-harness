import type { ProjectReviewPort } from '../project-card/types.ts';
import type { ProjectImportPort } from '../project-import-dialog/index.ts';
import type { InvestigationsPort } from '../investigations-dialog/index.ts';
import type { ProjectAppsPort } from '../project-apps-dialog/index.ts';
import type { ProjectSummary } from '../../../../core/src/contracts/projects.ts';
import type { ProjectCandidate } from '../../../../core/src/projects/project-page.ts';

/** What changes the graph. Each runs only on the user's click. */
export type ProjectEdits = {
  /** Makes a page with the headings of a project, lists it and opens it. */
  create: (name: string) => Promise<ProjectSummary>;
  /** The page the user looks at, if it can become a project. */
  candidate: () => Promise<ProjectCandidate | null>;
  /** Lists a page that exists. Its text stays as it is. */
  adopt: (page: ProjectSummary) => Promise<ProjectSummary>;
  /** Takes the project off the list. Its pages stay. */
  remove: (project: ProjectSummary) => Promise<void>;
};

export type ProjectInstructionsPort = {
  read: (uuid: string) => Promise<string>;
  save: (uuid: string, text: string) => Promise<void>;
};

/** Where the user's projects come from: the page "AI Projects" of the graph that is open. */
export type ProjectsPort = {
  /** In page order; null when the graph has no such page yet. */
  list: () => Promise<ProjectSummary[] | null>;
  openProject: (uuid: string) => void;
  /** What the AI follows in every chat of a project. Absent in the Logseq AI app. */
  instructions?: ProjectInstructionsPort;
  /** What Claude Code and other apps may do with a project. Absent in the Logseq AI app. */
  apps?: ProjectAppsPort;
  /** Brings files into a project. Absent in the Logseq AI app. */
  files?: ProjectImportPort;
  /** Questions over many notes. Absent in the Logseq AI app. */
  investigations?: InvestigationsPort;
  /** What the user sees when they come back to a project. Absent in the Logseq AI app. */
  review?: ProjectReviewPort;
  /** Absent where only Logseq can do it. */
  edit?: ProjectEdits;
};
