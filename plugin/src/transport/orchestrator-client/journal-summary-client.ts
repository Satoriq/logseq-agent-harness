import type { ModelChoice } from '../../../../core/src/contracts/orchestrator-settings.ts';
import type {
  SummaryEstimate,
  SummaryRequest,
  SummaryState,
} from '../../../../core/src/contracts/journal-summaries.ts';
import type { OrchestratorRequest } from './types';

const PATH = '/v1/journal-summaries';
/** Reading years of a journal takes Logseq a while. */
const ESTIMATE_TIMEOUT_MS = 180_000;

type Request = <T>(request: OrchestratorRequest) => Promise<T>;

/** The Orchestrator's routes for the summaries of the journal. */
export class JournalSummaryClient {
  readonly #request: Request;

  constructor(request: Request) {
    this.#request = request;
  }

  #post<T>(body: unknown, timeoutMs?: number): Promise<T> {
    return this.#request({ method: 'POST', path: PATH, body, timeoutMs });
  }

  state(): Promise<SummaryState> {
    return this.#request({ method: 'GET', path: PATH });
  }

  estimate(request: SummaryRequest): Promise<SummaryEstimate> {
    return this.#post({ action: 'estimate', ...request }, ESTIMATE_TIMEOUT_MS);
  }

  start(request: SummaryRequest): Promise<SummaryState> {
    return this.#post({ action: 'start', ...request });
  }

  /** Ends the run and turns the daily one off. */
  stop(): Promise<SummaryState> {
    return this.#post({ action: 'stop' });
  }

  /** Stops, and deletes the summaries that the user has not changed. */
  remove(): Promise<SummaryState> {
    return this.#post({ action: 'remove' }, ESTIMATE_TIMEOUT_MS);
  }

  /** Null turns the daily run off. */
  setDaily(choice: ModelChoice | null): Promise<SummaryState> {
    return this.#post({ action: 'daily', choice });
  }
}
