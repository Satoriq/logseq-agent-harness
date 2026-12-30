import { TERMS_VERSION } from '../../../../core/src/contracts/terms.ts';
import { log } from '../../shared/logger.ts';
import type { BridgeClient } from '../../transport/bridge-client/index.ts';

/** Tells the Bridge, which serves connected apps without the plugin. Only runs once the terms are accepted. */
export async function shareAcceptedTerms(bridge: Pick<BridgeClient, 'saveAcceptedTerms'> | null): Promise<void> {
  await bridge
    ?.saveAcceptedTerms(TERMS_VERSION)
    .catch((error: unknown) => log.warn('could not tell the Bridge that the terms are accepted', error));
}
