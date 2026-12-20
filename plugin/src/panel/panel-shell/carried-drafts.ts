import type { Draft } from '../../chat/chat-view/composer.ts';

/** What a chat view offers for its unsent message. */
export type DraftHolder = {
  /** Null when nothing is typed or attached. */
  readonly draft: Draft | null;
  restoreDraft: (draft: Draft) => void;
};

/** The unsent messages of a panel that is being replaced, by tab id. */
export function collectDrafts(views: ReadonlyMap<string, Pick<DraftHolder, 'draft'>>): ReadonlyMap<string, Draft> {
  const drafts = new Map<string, Draft>();

  for (const [tabId, view] of views) {
    const { draft } = view;
    if (draft) drafts.set(tabId, draft);
  }

  return drafts;
}

/**
 * Drafts that move with the chat into a new panel, such as the pop-out window and back.
 * The tabs come back from the saved layout with the same ids, and each draft goes into its tab once.
 */
export class CarriedDrafts {
  readonly #drafts: Map<string, Draft>;

  constructor(drafts: ReadonlyMap<string, Draft> = new Map()) {
    this.#drafts = new Map(drafts);
  }

  restoreInto(tabId: string, view: Pick<DraftHolder, 'restoreDraft'>): void {
    const draft = this.#drafts.get(tabId);
    if (!draft) return;

    this.#drafts.delete(tabId);
    view.restoreDraft(draft);
  }
}
