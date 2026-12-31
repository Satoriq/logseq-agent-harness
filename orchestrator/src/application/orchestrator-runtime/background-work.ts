import { PAUSED_FEATURES } from '../../../../core/src/contracts/paused-features.ts';
import { MINUTES_PER_HOUR, MS_PER_MINUTE } from '../../../../core/src/shared/units.ts';
import { JournalSummaries, SUMMARY_ERROR } from '../../journal-summaries/index.ts';
import { SummaryStore } from '../../journal-summaries/summary-store.ts';
import { APPS_CHAT_ID } from '../../mcp/client-connections/index.ts';
import { safeException } from '../../observability/orchestrator-logger/graph-exception.ts';
import { log } from '../../observability/orchestrator-logger/index.ts';
import { PinnedAnswers } from '../../pinned-answers/index.ts';
import { PinStore } from '../../pinned-answers/pin-store.ts';
import { BackgroundQuestions } from '../../providers/background-questions.ts';
import type { Provider } from '../../providers/provider-types.ts';
import type { RuntimeGraph, RuntimeStorage, RuntimeTools } from './runtime-services.ts';
import type { RuntimeOptions } from './types.ts';

const TICK_MS = MINUTES_PER_HOUR * MS_PER_MINUTE;
const TOOL = { summaries: 'journal_summaries', pins: 'pinned_answers' } as const;

type Services = RuntimeStorage & RuntimeGraph & RuntimeTools;

/** Work without a chat: summaries of the journal, and answers that are watched. Each has its own daily switch. */
export class BackgroundWork {
  readonly summaries: JournalSummaries | undefined;
  readonly pins: PinnedAnswers;
  readonly #isLogseqOpen: () => boolean;
  #timer: NodeJS.Timeout | undefined;

  constructor({ paths }: RuntimeOptions, services: Services, providers: () => readonly Provider[]) {
    const { graph, settings, review, audit, store: chats, noteSearch: search, notes, approvals } = services;
    const { reader, policy, guard } = graph;
    const writes = graph.actions?.memoryDependencies;
    const questionsFor = (tool: string): BackgroundQuestions =>
      new BackgroundQuestions({ tool, providers, limits: () => settings.workLimits(), policy, review, audit });

    this.#isLogseqOpen = () => approvals.hasUi(APPS_CHAT_ID);
    this.pins = new PinnedAnswers({
      ...{ reader, policy, chats, search, notes, store: new PinStore(paths.pinnedAnswers) },
      ...{ questions: questionsFor(TOOL.pins), graph: () => guard.graph, ensureGraph: () => guard.ensureGraphOpen() },
    });
    this.summaries =
      writes &&
      new JournalSummaries({
        ...{ writes, pages: reader, store: new SummaryStore(paths.journalSummaries) },
        questions: questionsFor(TOOL.summaries),
      });
    // What was running belongs to the graph the user left.
    guard.onMove(() => {
      void this.summaries?.stop(SUMMARY_ERROR.stopped);
      void this.pins.stop();
    });
  }

  get isBusy(): boolean {
    return this.pins.isBusy || this.summaries?.isBusy === true;
  }

  start(): void {
    this.#timer ??= setInterval(() => void this.tick(), TICK_MS);
    this.#timer.unref();
  }

  async stop(): Promise<void> {
    clearInterval(this.#timer);
    this.#timer = undefined;
    await Promise.all([this.summaries?.stop(), this.pins.stop()]);
  }

  /** New notes are found by the index in Logseq, and its graph has to be open to be read. */
  async tick(): Promise<void> {
    if (!this.#isLogseqOpen()) return;

    try {
      if (!PAUSED_FEATURES.pinnedAnswers) await this.pins.runDaily();
      if (!PAUSED_FEATURES.journalSummaries) await this.summaries?.runDaily();
    } catch (error) {
      log.warn('daily background work failed', safeException(error));
    }
  }
}
