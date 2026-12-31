import type { PromptPort } from '../mode-prompt.ts';
import type { ProjectSummary } from '../../../../core/src/contracts/projects.ts';
import type { JobList } from '../../../../core/src/contracts/scheduled-jobs.ts';
import type { TaskJobList } from '../../../../core/src/contracts/task-jobs.ts';
import type { OpenPage, ProviderInfo } from '../../contracts/plugin-contracts.ts';
import type { ModelChoice } from '../../shared/popup-menu/index.ts';
import type { JobClient } from '../../transport/orchestrator-client/job-client.ts';
import type { JobDraft } from './job-draft.ts';

export type JobsPort = Omit<JobClient, 'notesChanged'>;

/** A job that is being set up. `id` is there when it changes a job that exists. */
export type OpenForm = { id: string | null; draft: JobDraft };

export type JobsDialogOptions = {
  prompts?: PromptPort | null;
  doc: Document;
  host: HTMLElement;
  /** Null while the panel has no Orchestrator. */
  port: JobsPort | null;
  /** Only the Orchestrator's. Browser-local models have no tools for this. */
  providers: () => ProviderInfo[];
  /** What a new chat would use. */
  defaultModel: () => ModelChoice;
  projects: () => Promise<ProjectSummary[]>;
  /** The page open in Logseq, to try a job on. */
  page: () => OpenPage | null;
  openChat: (id: string) => void;
  openBlock: (uuid: string) => void;
  /** A form that was closed without saving. */
  unfinished: OpenForm | null;
  onClosed: (unfinished: OpenForm | null) => void;
  /** The list as the Orchestrator has it now, for the button's number. */
  onList: (list: JobList) => void;
  onTasks: (list: TaskJobList) => void;
};
