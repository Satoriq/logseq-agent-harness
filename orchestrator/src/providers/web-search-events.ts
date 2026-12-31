import { WHITESPACE_RUN } from '../../../core/src/shared/text-patterns.ts';
import type { TurnRequest } from './provider-types.ts';

const MAX_SEARCH_LABEL_CHARS = 80;

export function searchLabel(...queries: string[]): string {
  const labels = new Set<string>();

  for (const raw of queries) {
    const query = raw.replace(WHITESPACE_RUN, ' ').trim();
    if (!query) continue;

    const short = query.length > MAX_SEARCH_LABEL_CHARS ? `${query.slice(0, MAX_SEARCH_LABEL_CHARS)}…` : query;
    labels.add(`"${short}"`);
  }

  return labels.size ? `searching the web: ${[...labels].join(', ')}` : 'searching the web';
}

/** One tracker per turn. Providers can repeat a start or replay an old result. */
export class WebSearchEvents {
  readonly #active = new Map<string, string>();
  readonly #emit: TurnRequest['emit'];

  constructor(emit: TurnRequest['emit']) {
    this.#emit = emit;
  }

  start(callId: string, label: string, onStart?: () => void): void {
    if (this.#active.has(callId)) return;

    this.#active.set(callId, label);
    onStart?.();
    this.#emit({ type: 'tool.start', callId, name: 'web_search', label });
  }

  finish(callId: string, ok: boolean, { summary, label }: { summary: string; label?: string }): void {
    const initial = this.#active.get(callId);
    if (!this.#active.delete(callId)) return;

    const update = label && label !== initial ? { label } : {};
    this.#emit({ type: 'tool.end', callId, ok, summary, ...update });
  }
}
