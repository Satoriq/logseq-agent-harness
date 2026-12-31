import { SCORED_CANDIDATES } from '../../../core/src/contracts/found-notes.ts';
import { lexical } from '../engine/lexical/service.ts';
import { sha256Hex } from '../engine/native-rag/text-hash.ts';
import { policyFromPluginPrivacySnapshot } from '../engine/privacy-store/index.ts';
import { loadPrivacySnapshot } from './logseq-host.ts';
import { omitUndefined } from '../../../core/src/shared/objects.ts';
import { errorMessage } from '../../../core/src/shared/errors.ts';
import type { PanelDeps } from '../panel/panel-shell/types.ts';
import { log } from '../shared/logger.ts';
import type { SendInput } from '../transport/orchestrator-client/index.ts';
import { orchestratorGraphName } from './orchestrator-privacy-sync.ts';
import type { GraphNoteIndex, NoteIndex } from './browser-local/note-index.ts';
import { chatHistoryAccess } from '../settings/plugin-settings-schema/chat-history-settings.ts';
import { activeGraphName, currentSettings } from './logseq-host.ts';

function validPage({ offset, limit }: { offset: number; limit: number }) {
  return (
    Number.isSafeInteger(offset) &&
    offset >= 0 &&
    Number.isSafeInteger(limit) &&
    limit > 0 &&
    limit <= SCORED_CANDIDATES
  );
}

async function compatiblePolicy(graph: string, digest?: string) {
  if (!digest) return null;

  const name = await activeGraphName();
  if (!name || orchestratorGraphName(name) !== graph) throw new Error('Graph changed.');

  const snapshot = await loadPrivacySnapshot(name);
  const key = policyFromPluginPrivacySnapshot(snapshot).lexicalKey(snapshot.bannedWords);
  return digest === sha256Hex(key) ? { graph: name, policyKey: key } : null;
}

export type NoteRef = { uuid: string; ordinal: number };

type SearchRequest = Parameters<NonNullable<PanelDeps['searchNotes']>>[0];

/** The privacy view a provider's results are for. Unknown providers count as cloud: the stricter view. */
export function providerLocality(provider: string): 'local' | 'cloud' {
  return provider === 'ollama' ? 'local' : 'cloud';
}

/**
 * Note search for Orchestrator models. The Orchestrator keeps no note index, so this
 * panel's browser index answers, with block refs only: the Orchestrator re-reads
 * them through the model's privacy view.
 */
export class OrchestratorNoteSearch {
  readonly #noteIndex: NoteIndex;
  readonly #syncPrivacy: () => Promise<void>;

  constructor(noteIndex: NoteIndex, syncPrivacy: () => Promise<void>) {
    this.#noteIndex = noteIndex;
    this.#syncPrivacy = syncPrivacy;
  }

  /** True when this window shows the graph the Orchestrator reads; a second Logseq window may not. */
  async showsGraph(orchestratorGraph: string): Promise<boolean> {
    const current = await activeGraphName();
    return current !== null && orchestratorGraphName(current) === orchestratorGraph;
  }

  /** Answers search_knowledge and index requests from background work such as pinned answers. */
  async search({
    query,
    graph,
    notes,
    lexical: wordRequest,
    policyDigest,
    purpose = 'requested',
    ...options
  }: SearchRequest): Promise<NoteRef[]> {
    if (!(await this.showsGraph(graph))) {
      throw new Error(
        'Logseq shows a different graph than the Orchestrator reads, so the note index was not searched.',
      );
    }

    const verified = await compatiblePolicy(graph, policyDigest);

    if (wordRequest) {
      if (!verified || options.project || !validPage(wordRequest)) return [];

      const hits = await lexical.search({
        ...verified,
        query,
        locality: options.locality,
        limit: wordRequest.limit,
        offset: wordRequest.offset,
        include: wordRequest.include,
      });
      return hits?.map(({ uuid }) => ({ uuid, ordinal: 0 })) ?? [];
    }

    const allowLexical = !!verified;
    const index = await this.#builtIndex();

    if (!index) {
      throw new Error('This graph has no note index yet. The user can build it in Settings → Note search.');
    }

    return index.rag.searchRefs(query, { ...options, allowLexical, ...omitUndefined({ limit: notes }), purpose });
  }

  /** What the note index finds for each @ai question, with saved chats if the user lets @ai read them, for the Orchestrator model that answers it. */
  async findForNotes(
    notes: readonly { uuid: string; text: string }[],
    locality: 'local' | 'cloud',
  ): Promise<Record<string, NoteRef[]>> {
    const found: Record<string, NoteRef[]> = {};

    try {
      const index = await this.#builtIndex();
      if (!index) return found;

      for (const note of notes) {
        // The note itself is read anyway; the rest is what the question is about.
        const pastChats = chatHistoryAccess(currentSettings()).mentions;
        const refs = await index.rag.searchRefs(note.text, { locality, purpose: 'automatic', pastChats });
        const others = refs.filter((ref) => ref.uuid.toLowerCase() !== note.uuid);
        if (others.length > 0) found[note.uuid] = others;
      }
    } catch (error) {
      log.warn('the note index could not search for @ai', error);
    }

    return found;
  }

  /** Sync privacy before both preview and send. The model requests notes later through search_knowledge. */
  readonly prepareSend = async (input: SendInput): Promise<SendInput> => {
    try {
      await this.#syncPrivacy();
    } catch (error) {
      const reason = errorMessage(error, 'unknown error');
      throw new Error(`Not sent: the Orchestrator didn't receive your privacy lists (${reason}).`, { cause: error });
    }

    return input;
  };

  async #builtIndex(): Promise<GraphNoteIndex | null> {
    const index = await this.#noteIndex.forActiveGraph();
    return (await index.rag.hasIndex()) ? index : null;
  }
}
