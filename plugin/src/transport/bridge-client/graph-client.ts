import type { PageRefs } from '../../../../core/src/contracts/panel-state.ts';
import type { BridgePrivacySync } from '../../../../core/src/policy/privacy-levels.ts';
import type { SettingsState } from '../../contracts/plugin-contracts';
import { BridgeError, BRIDGE_HTTP_STATUS } from './bridge-error.ts';
import type { BridgeRequest } from './types.ts';

type Request = <T>(request: BridgeRequest) => Promise<T>;

/** Graph selection, privacy synchronization and filtered search replies travel together. */
export class GraphClient {
  readonly #request: Request;
  constructor(request: Request) {
    this.#request = request;
  }
  #call<T>(method: string, path: string, body?: unknown): Promise<T> {
    return this.#request({ method, path, body });
  }
  pageContext(): Promise<PageRefs> {
    return this.#call('GET', '/v1/page-context');
  }

  publishPages(graph: string, refs: PageRefs): Promise<void> {
    return this.#call('POST', '/v1/page-context', { graph, ...refs });
  }

  /** The folder tells the Bridge which graph of this name is open, and where its images are. */
  async selectGraph(graph: string, path?: string): Promise<void> {
    try {
      await this.#call('POST', '/v1/active-graph', path === undefined ? { graph } : { graph, path });
    } catch (error) {
      if (!(
        error instanceof BridgeError &&
        error.status === BRIDGE_HTTP_STATUS.notFound &&
        (await this.#call<SettingsState>('GET', '/v1/settings')).graph === graph
      )) {
        throw error;
      }
    }
  }

  /** The answer to a search_knowledge request: block refs from the note index, or why not. */
  completeNoteSearch(
    id: string,
    result: { refs: readonly { uuid: string; ordinal: number }[]; lexical?: true } | { error: string },
  ): Promise<{ ok: boolean }> {
    return this.#call(
      'POST',
      `/v1/note-search/${encodeURIComponent(id)}`,
      'refs' in result
        ? { ok: true, refs: [...result.refs], ...(result.lexical ? { lexical: true } : {}) }
        : { ok: false, message: result.error },
    );
  }

  /** One graph's privacy lists and banned words, which the Bridge then enforces for that graph. */
  syncPrivacy(privacySync: BridgePrivacySync): Promise<SettingsState> {
    return this.#call('POST', '/v1/settings', { privacySync });
  }
}
