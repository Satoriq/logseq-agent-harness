import { HTTP_STATUS } from '../../../../core/src/contracts/http-status.ts';
import { ToolInputError } from '../../tools/tool-contracts/index.ts';
import { badRequest, HttpError } from '../http-error.ts';
import type { ModelChoice } from '../../../../core/src/contracts/bridge-settings.ts';
import { isRecord } from '../../../../core/src/shared/guards.ts';

/** What is wrong with a request, such as a missing model, is for the user to read. */
export async function explained(run: () => Promise<void>): Promise<void> {
  try {
    await run();
  } catch (error) {
    throw error instanceof ToolInputError ? new HttpError(HTTP_STATUS.conflict, error.message) : error;
  }
}

export function readChoice(value: unknown): ModelChoice {
  if (!isRecord(value) || typeof value.provider !== 'string' || typeof value.model !== 'string') {
    throw badRequest('"choice" must name a provider and a model');
  }

  return { provider: value.provider, model: value.model };
}
