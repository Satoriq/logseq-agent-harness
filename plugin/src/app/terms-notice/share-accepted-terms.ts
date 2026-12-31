import { TERMS_VERSION } from '../../../../core/src/contracts/terms.ts';
import { log } from '../../shared/logger.ts';
import type { OrchestratorClient } from '../../transport/orchestrator-client/index.ts';

/** Tells the Orchestrator, which serves connected apps without the plugin. Only runs once the terms are accepted. */
export async function shareAcceptedTerms(
  orchestrator: Pick<OrchestratorClient, 'saveAcceptedTerms'> | null,
): Promise<void> {
  await orchestrator
    ?.saveAcceptedTerms(TERMS_VERSION)
    .catch((error: unknown) => log.warn('could not tell the Orchestrator that the terms are accepted', error));
}
