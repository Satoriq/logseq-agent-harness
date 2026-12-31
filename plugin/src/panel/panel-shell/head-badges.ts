import { PAUSED_FEATURES } from '../../../../core/src/contracts/paused-features.ts';
import { MemoryBadge } from './memory-badge.ts';
import { PinnedBadge } from './pinned-badge.ts';
import { SummariesBadge } from './summaries-badge.ts';
import type { PanelDeps } from './types.ts';

type HeadBadgesOptions = { signal: AbortSignal; openPinned: () => void };

/** The buttons in the top bar that are there only while something needs the user. */
export class HeadBadges {
  readonly memory: MemoryBadge;
  readonly pinned: PinnedBadge;
  readonly summaries: SummariesBadge;

  constructor(dependencies: Pick<PanelDeps, 'doc' | 'orchestrator'>, { signal, openPinned }: HeadBadgesOptions) {
    this.memory = new MemoryBadge(dependencies.doc);
    this.pinned = new PinnedBadge(dependencies, signal, openPinned);
    this.summaries = new SummariesBadge(dependencies, signal);
  }

  get roots(): HTMLElement[] {
    return [this.memory.root, this.pinned.root, this.summaries.root];
  }

  refresh(): void {
    if (!PAUSED_FEATURES.pinnedAnswers) void this.pinned.refresh();
    if (!PAUSED_FEATURES.journalSummaries) void this.summaries.refresh();
  }
}
