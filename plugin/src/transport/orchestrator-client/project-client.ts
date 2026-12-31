import type { ForgetPreview } from '../../../../core/src/contracts/forget.ts';
import type { ProjectAppChange, ProjectAppState } from '../../../../core/src/contracts/project-access.ts';
import type { ImportResult, MeetingRequest, PickedImport } from '../../../../core/src/contracts/project-import.ts';
import type {
  InvestigationEstimate,
  InvestigationRequest,
  InvestigationSummary,
} from '../../../../core/src/contracts/investigations.ts';
import type { ModelChoice } from '../../../../core/src/contracts/orchestrator-settings.ts';
import type { ProjectSummary } from '../../../../core/src/contracts/projects.ts';
import type { OrchestratorRequest } from './types';

/** Listing hundreds of pages takes Logseq a while. */
const GENERATION_TIMEOUT_MS = 960_000;
const COUNT_TIMEOUT_MS = 180_000;

type Request = <T>(request: OrchestratorRequest) => Promise<T>;

/** The Orchestrator's routes for the user's projects, and for forgetting a note. */
export class ProjectClient {
  readonly #request: Request;

  constructor(request: Request) {
    this.#request = request;
  }

  #call<T>(method: string, path: string, body?: unknown): Promise<T> {
    return this.#request({ method, path, body });
  }

  /** Null when the graph has no page for them. */
  async list(): Promise<ProjectSummary[] | null> {
    return (await this.#call<{ projects: ProjectSummary[] | null }>('GET', '/v1/projects')).projects;
  }

  apps(uuid: string): Promise<ProjectAppState> {
    return this.#call('GET', `/v1/project-access/${encodeURIComponent(uuid)}`);
  }

  changeApps(uuid: string, change: ProjectAppChange): Promise<ProjectAppState> {
    return this.#call('POST', `/v1/project-access/${encodeURIComponent(uuid)}`, change);
  }

  /** What importing the file would do; with `apply`, it is imported. */
  importFile(uuid: string, file: PickedImport, apply: boolean): Promise<ImportResult> {
    return this.#call('POST', `/v1/project-import/${encodeURIComponent(uuid)}`, { ...file, apply });
  }

  generate(uuid: string, request: MeetingRequest): Promise<{ answer: string; journal?: string }> {
    const path = `/v1/project-import/${encodeURIComponent(uuid)}/generate`;
    return this.#request({ method: 'POST', path, body: request, timeoutMs: GENERATION_TIMEOUT_MS });
  }

  /** Marks the pages of a private part of the project too. */
  markPrivate(uuid: string): Promise<unknown> {
    return this.#call('POST', `/v1/project-private/${encodeURIComponent(uuid)}`);
  }

  async investigations(project: string): Promise<InvestigationSummary[]> {
    const path = `/v1/investigations/${encodeURIComponent(project)}`;
    return (await this.#call<{ investigations: InvestigationSummary[] }>('GET', path)).investigations;
  }

  estimateInvestigation(project: string, request: InvestigationRequest): Promise<InvestigationEstimate> {
    const path = `/v1/investigations/${encodeURIComponent(project)}`;
    return this.#request({ method: 'POST', path, body: request, timeoutMs: COUNT_TIMEOUT_MS });
  }

  startInvestigation(project: string, request: InvestigationRequest): Promise<unknown> {
    return this.#call('POST', `/v1/investigations/${encodeURIComponent(project)}`, { ...request, apply: true });
  }

  stopInvestigation(uuid: string): Promise<unknown> {
    return this.#call('POST', `/v1/investigation/${encodeURIComponent(uuid)}`, { action: 'stop' });
  }

  continueInvestigation(uuid: string, choice: ModelChoice): Promise<unknown> {
    return this.#call('POST', `/v1/investigation/${encodeURIComponent(uuid)}`, { action: 'continue', choice });
  }

  forgetPreview(uuid: string): Promise<ForgetPreview> {
    return this.#call('GET', `/v1/forget/${encodeURIComponent(uuid)}`);
  }

  /** Removes the block, and the copies with these ids. */
  forget(uuid: string, copies: readonly string[]): Promise<unknown> {
    return this.#call('POST', `/v1/forget/${encodeURIComponent(uuid)}`, { copies });
  }
}
