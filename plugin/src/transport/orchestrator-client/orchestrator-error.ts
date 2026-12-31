import { isRecord } from '../../../../core/src/shared/guards.ts';

/** HTTP statuses the panel tells apart. */
export const ORCHESTRATOR_HTTP_STATUS = { unauthorized: 401, forbidden: 403, notFound: 404 } as const;

/** An Orchestrator answer that wasn't a success: `status` is the HTTP status, 0 when the Orchestrator wasn't reached. */
export class OrchestratorError extends Error {
  readonly status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

/** True when the Orchestrator answered but does not accept this panel's token. */
export function isTokenRefused(error: unknown): boolean {
  const status = isRecord(error) ? error.status : undefined;
  return status === ORCHESTRATOR_HTTP_STATUS.unauthorized || status === ORCHESTRATOR_HTTP_STATUS.forbidden;
}
