import { HTTP_STATUS } from '../../../../core/src/contracts/http-status.ts';
import { PROJECT_ERROR } from '../../../../core/src/projects/project-constants.ts';
import { ProjectError } from '../../../../core/src/projects/project-page.ts';
import { ToolInputError } from '../../tools/tool-contracts/index.ts';
import { badRequest, HttpError } from '../http-error.ts';
import type { ModelChoice } from '../../../../core/src/contracts/orchestrator-settings.ts';
import { isRecord } from '../../../../core/src/shared/guards.ts';

/** What is wrong with a request, such as a missing model, is for the user to read. */
export async function explained(run: () => Promise<void>): Promise<void> {
  try {
    await run();
  } catch (error) {
    const reason = reasonFor(error);
    throw reason === null ? error : new HttpError(HTTP_STATUS.conflict, reason);
  }
}

function reasonFor(error: unknown): string | null {
  if (error instanceof ToolInputError) return error.message;
  if (!(error instanceof ProjectError)) return null;

  return error.message === PROJECT_ERROR.missing ? PROJECT_ERROR.notOpen : error.message;
}

export function readChoice(value: unknown): ModelChoice {
  if (!isRecord(value) || typeof value.provider !== 'string' || typeof value.model !== 'string') {
    throw badRequest('"choice" must name a provider and a model');
  }

  return { provider: value.provider, model: value.model };
}
