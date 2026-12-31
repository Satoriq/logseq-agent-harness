import type { BridgeClient, SendInput } from '../../../plugin/src/transport/bridge-client/index.ts';
import { earlierQuestions } from '../../../core/src/rag/follow-up-search.ts';
import { log } from '../../../plugin/src/shared/logger.ts';
import { MAX_NOTE_QUERY_CHARS } from './helper-renderer-constants.ts';

/**
 * The app has no note index, so before a message goes out the Bridge asks the plugin in Logseq
 * for its close matches: the same notes the panel in Logseq adds. Block refs only; the Bridge
 * re-reads them in the model's privacy view. Logseq closed, or no index: the message goes without.
 */
export function notesFromLogseq(bridge: () => BridgeClient | null): (input: SendInput) => Promise<SendInput> {
  return async (input) => {
    const client = bridge();
    const query = input.text.trim().slice(0, MAX_NOTE_QUERY_CHARS);
    if (!client || input.retrieved !== undefined || query === '') return input;

    try {
      const earlier = earlierQuestions(input.earlier ?? []);
      return { ...input, retrieved: await client.notesInLogseq({ query, provider: input.provider, earlier }) };
    } catch (error) {
      log.info('Logseq did not search its note index for this message', error);
      return input;
    }
  };
}
