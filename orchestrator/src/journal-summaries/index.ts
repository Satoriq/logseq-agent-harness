import { SUMMARY_RANGE, JOURNAL_SUMMARIES_PAGE } from '../../../core/src/contracts/journal-summaries.ts';
import type {
  SummaryEstimate,
  SummaryRange,
  SummaryRequest,
  SummaryState,
} from '../../../core/src/contracts/journal-summaries.ts';
import type { ModelChoice } from '../../../core/src/contracts/orchestrator-settings.ts';
import { chainOf } from '../../../core/src/graph/graph-entities.ts';
import { withoutNumberedSources } from '../../../core/src/graph/numbered-sources.ts';
import { journalWeek, periodKeyOf, weeksBefore } from '../../../core/src/journal/journal-periods.ts';
import type { Period } from '../../../core/src/journal/journal-periods.ts';
import { toJournalDay } from '../../../core/src/shared/journal-day.ts';
import { omitKeys } from '../../../core/src/shared/objects.ts';
import { LOCAL_MODEL_CONTEXT_CHARS_PER_TOKEN } from '../../../core/src/shared/local-model-context.ts';
import { HOURS_PER_DAY, MINUTES_PER_HOUR, MS_PER_MINUTE } from '../../../core/src/shared/units.ts';
import { readNoteText } from '../investigations/note-text.ts';
import type { Locality } from '../policy/privacy-policy/index.ts';
import type { BackgroundQuestions } from '../providers/background-questions.ts';
import { fingerprint } from '../tools/graph-write-tools/import-ledger.ts';
import type { WriteCall } from '../tools/graph-write-tools/approval-flow.ts';
import type { WriteToolDeps } from '../tools/graph-write-tools/index.ts';
import { userCall } from '../tools/graph-write-tools/user-call.ts';
import { ToolInputError } from '../tools/tool-contracts/index.ts';
import { journalWeeks, weekParts } from './journal-weeks.ts';
import type { JournalDeps, WeekNotes } from './journal-weeks.ts';
import { linesUnder, removeEmptyMonths, writeSummary, writtenFingerprint } from './summary-page.ts';
import type { SourcedPoint } from './summary-page.ts';
import { parseSummary, summaryPrompt } from './summary-prompt.ts';
import { SummaryRun } from './summary-run.ts';
import type { SummaryEntry, SummaryStore } from './summary-store.ts';

const MS_PER_DAY = HOURS_PER_DAY * MINUTES_PER_HOUR * MS_PER_MINUTE;
/** The task, which every question sends again, and room for a month's summaries. */
const OVERHEAD_CHARACTERS = 2_000;
const TOOL = 'journal_summaries';
const DAILY_RANGE: SummaryRange = 'quarter';

export const SUMMARY_ERROR = {
  busy: 'The summaries are being written already.',
  noGraph: 'No Logseq graph is open.',
  stopped: 'It stopped because Logseq moved to another graph.',
} as const;

export type JournalSummariesDeps = {
  writes: WriteToolDeps;
  pages: JournalDeps['pages'];
  store: SummaryStore;
  questions: BackgroundQuestions;
  now?: () => number;
};

type Month = { period: Period; weeks: WeekNotes[] };
/** Numbered lines for one question, with the block behind each number. */
type Lines = { text: string; uuids: string[] };
type Written = { period: Period; month: Period; points: SourcedPoint[]; source: string };

function dayNumber(time: number): number {
  const date = new Date(time);
  return toJournalDay({ year: date.getFullYear(), month: date.getMonth() + 1, day: date.getDate() });
}

/**
 * Writes the finished weeks of the journal in a few lines each, and each finished month from its weeks. The user
 * starts it, or lets it run once a day. A summary the user changed is never written again.
 */
export class JournalSummaries {
  readonly #dependencies: JournalSummariesDeps;
  readonly #now: () => number;
  #run: { run: SummaryRun; settled: Promise<void> } | null = null;
  #problem: string | undefined;

  constructor(dependencies: JournalSummariesDeps) {
    this.#dependencies = dependencies;
    this.#now = dependencies.now ?? Date.now;
  }

  get isBusy(): boolean {
    return this.#run !== null;
  }

  async state(): Promise<SummaryState> {
    const { writes, store } = this.#dependencies;
    await writes.ensureGraph();
    const { entries, daily } = await store.get(this.#graph());
    const written = Object.entries(entries).filter(([, { block }]) => block !== null);
    const weeks = written.filter(([key]) => key.includes('W')).length;
    const page = await writes.reader.pageByTitle(JOURNAL_SUMMARIES_PAGE);
    const run = this.#run?.run.progress ?? null;
    return {
      ...{ weeks, months: written.length - weeks, page: page?.uuid ?? null, run, daily },
      ...(this.#problem === undefined ? {} : { problem: this.#problem }),
    };
  }

  async estimate({ range, choice }: SummaryRequest): Promise<SummaryEstimate> {
    const model = await this.#dependencies.questions.model(choice);
    const months = await this.#due(range, model.provider.locality);
    const weeks = months.flatMap((month) => month.weeks);
    const characters = weeks.reduce((sum, week) => sum + week.characters + OVERHEAD_CHARACTERS, 0);
    return {
      ...{ weeks: weeks.length, months: months.filter(({ period }) => this.#isMonthOver(period)).length },
      tokens: Math.ceil((characters + months.length * OVERHEAD_CHARACTERS) / LOCAL_MODEL_CONTEXT_CHARS_PER_TOKEN),
    };
  }

  async start({ range, choice }: SummaryRequest): Promise<void> {
    this.#requireFree();
    const model = await this.#dependencies.questions.model(choice);
    await this.#dependencies.writes.ensureGraph();
    this.#requireFree();
    const run = new SummaryRun(model, this.#graph());
    this.#problem = undefined;
    const settled = this.#work(run, range)
      .catch((error: unknown) => {
        if (!run.controller.signal.aborted) this.#problem = (error as Error).message;
      })
      .finally(() => {
        this.#run = null;
      });
    this.#run = { run, settled };
  }

  /** Waits until nothing is written any more. What is there stays. */
  async stop(problem?: string): Promise<void> {
    if (!this.#run) return;

    const { run, settled } = this.#run;
    run.controller.abort();
    await settled;
    this.#problem = problem;
  }

  /** The user wants no more of this: the run ends, and the daily one is off too. */
  async stopAll(): Promise<void> {
    await this.stop();
    const { daily } = await this.#dependencies.store.get(this.#graph());
    if (daily) await this.setDaily(null);
  }

  /** Stops, and deletes what was written. A summary with the user's own words in it stays. */
  async removeAll(): Promise<void> {
    const { writes, store } = this.#dependencies;
    await writes.ensureGraph();
    await this.stopAll();
    const call = await userCall(writes, { locality: 'local' });
    const { graph } = call.writer;

    for (const [key, entry] of Object.entries((await store.get(graph)).entries)) {
      const known = await knownSummary(call, entry);
      if (known?.isTheirs) continue;

      if (known) await call.writer.apply(['remove', 'block'], { uuid: known.block });

      await store.change(graph, (stored) => ({ ...stored, entries: omitKeys(stored.entries, [key]) }));
    }

    await removeEmptyMonths(call);
    void writes.audit?.record({
      kind: 'write',
      chatId: 'orchestrator',
      tool: TOOL,
      outcome: 'applied',
      targetUuids: [],
    });
    writes.onApplied?.();
  }

  async setDaily(daily: ModelChoice | null): Promise<void> {
    if (daily) await this.#dependencies.questions.model(daily);

    await this.#dependencies.writes.ensureGraph();
    await this.#dependencies.store.change(this.#graph(), (known) => ({ ...known, daily, checkedAt: 0 }));
  }

  /** Called every now and then. Reads the journal at most once a day. */
  async runDaily(): Promise<void> {
    const { graph } = this.#dependencies.writes;
    if (this.#run || graph === null) return;

    const { daily, checkedAt } = await this.#dependencies.store.get(graph);
    if (!daily || this.#now() - checkedAt < MS_PER_DAY) return;

    await this.#dependencies.store.change(graph, (known) => ({ ...known, checkedAt: this.#now() }));
    await this.start({ range: DAILY_RANGE, choice: daily });
  }

  #graph(): string {
    const { graph } = this.#dependencies.writes;
    if (graph === null) throw new ToolInputError(SUMMARY_ERROR.noGraph);

    return graph;
  }

  #requireFree(): void {
    if (this.#run) throw new ToolInputError(SUMMARY_ERROR.busy);
  }

  #isMonthOver({ key }: Period): boolean {
    return journalWeek(dayNumber(this.#now())).month.key > key;
  }

  /** The months with something to write, newest first, each with the weeks that are missing or outdated. */
  async #due(range: SummaryRange, locality: Locality): Promise<Month[]> {
    const { writes, pages, store } = this.#dependencies;
    const { reader, policy, ensureGraph } = writes;
    await ensureGraph();
    const today = dayNumber(this.#now());
    // The month in which the range begins is left out, because only some of its weeks would be read.
    const after = range === 'all' ? null : journalWeek(weeksBefore(today, SUMMARY_RANGE[range])).month.key;
    const weeks = await journalWeeks({ reader, policy, ensureGraph, pages }, { today, after, locality });
    const { entries } = await store.get(this.#graph());
    const blocks = Object.values(entries).flatMap(({ block }) => block ?? []);
    const found = blocks.length === 0 ? [] : await reader.byUuids(blocks);
    const present = new Set(found.flatMap(({ uuid }) => uuid?.toLowerCase() ?? []));

    const isMissing = (key: string): boolean => {
      const entry = entries[key];
      return !entry || (entry.block !== null && !present.has(entry.block));
    };

    // What a cloud model wrote from what it may see is not outdated for a local one, which sees more.
    const isOutdated = ({ week, fingerprint: source }: WeekNotes): boolean =>
      isMissing(week.key) || (entries[week.key]?.locality === locality && entries[week.key]?.source !== source);

    return [...Map.groupBy(weeks, ({ month }) => month.key).values()].flatMap((ofMonth): Month[] => {
      const [first] = ofMonth;
      if (!first) return [];

      const due = ofMonth.filter(isOutdated);
      const isMonthDue = this.#isMonthOver(first.month) && isMissing(first.month.key);
      return due.length > 0 || isMonthDue ? [{ period: first.month, weeks: due }] : [];
    });
  }

  async #work(run: SummaryRun, range: SummaryRange): Promise<void> {
    const months = await this.#due(range, run.model.provider.locality);
    const steps = months.map(({ period, weeks }) => weeks.length + (this.#isMonthOver(period) ? 1 : 0));
    run.expect(steps.reduce((sum, count) => sum + count, 0));

    for (const { period, weeks } of months) {
      for (const week of weeks) {
        await this.#writeWeek(run, week);
        run.finishStep();
      }

      if (!this.#isMonthOver(period)) continue;

      await this.#writeMonth(run, period);
      run.finishStep();
    }
  }

  async #call({ model, graph, controller }: SummaryRun): Promise<WriteCall> {
    controller.signal.throwIfAborted();
    const call = await userCall(this.#dependencies.writes, { locality: model.provider.locality });
    if (call.writer.graph !== graph) throw new Error(SUMMARY_ERROR.stopped);

    return call;
  }

  async #writeWeek(run: SummaryRun, week: WeekNotes): Promise<void> {
    const { writes } = this.#dependencies;
    const { locality } = run.model.provider;
    const points: SourcedPoint[] = [];

    for (const part of weekParts(week, run.model.maxCharacters)) {
      const { text, lines } = await readNoteText(writes, part, { locality });
      points.push(...(await this.#ask(run, week.week, { text, uuids: lines.map(({ uuid }) => uuid) })));
    }

    await this.#write(run, { period: week.week, month: week.month, points, source: week.fingerprint });
  }

  /** From the summaries of its weeks, as this model may see them. */
  async #writeMonth(run: SummaryRun, period: Period): Promise<void> {
    const call = await this.#call(run);
    const lines = await this.#weekLines(call, period);
    const text = lines.map((line, index) => `[${index + 1}] ${line.text}`).join('\n');
    const uuids = lines.map(({ uuid }) => uuid);
    const points = await this.#ask(run, period, { text, uuids });
    await this.#write(run, { period, month: period, points, source: fingerprint(text) });
  }

  async #weekLines(call: WriteCall, { key }: Period): Promise<{ uuid: string; text: string }[]> {
    const { entries } = await this.#dependencies.store.get(call.writer.graph);
    const lines: { uuid: string; text: string }[] = [];

    for (const block of weekBlocks(entries)) {
      const [node] = await call.notes.reader.byUuids([block]);
      const [parent] = node ? chainOf(node) : [];
      if (!parent || periodKeyOf(parent.title)?.key !== key) continue;

      const visible = (await linesUnder(call, block)).filter((line) => call.notes.canSee(line, chainOf(line)));

      for (const { uuid, title } of visible) {
        const text = withoutNumberedSources(title).trim();
        if (uuid && text !== '') lines.push({ uuid, text });
      }
    }

    return lines;
  }

  async #ask(
    { model, controller }: SummaryRun,
    { level, key }: Period,
    { text, uuids }: Lines,
  ): Promise<SourcedPoint[]> {
    if (uuids.length === 0) return [];

    const points = await this.#dependencies.questions.ask({
      ...{ model, about: { id: key, step: key }, systemPrompt: summaryPrompt(level), signal: controller.signal },
      ...{ text: `<journal>\n${text}\n</journal>`, sentUuids: uuids },
      parse: (reply) => parseSummary(reply, uuids.length),
    });
    return points.map((point) => ({
      text: point.text,
      sources: point.lines.flatMap((line) => uuids[line - 1] ?? []),
    }));
  }

  async #write(run: SummaryRun, written: Written): Promise<void> {
    const { store } = this.#dependencies;
    const { period, points, source } = written;
    const call = await this.#call(run);
    const { locality } = run.model.provider;
    const known = await knownSummary(call, (await store.get(run.graph)).entries[period.key]);

    // The user changed it, so it is theirs now. Without anything new to say, what is there stays too.
    if (known && (known.isTheirs || points.length === 0)) {
      return store.setEntry(run.graph, period.key, { ...known.entry, source, locality });
    }

    const block = points.length === 0 ? null : await this.#writeBlock(call, written, known?.block ?? null);
    const fingerprintNow = writtenFingerprint(block ? await linesUnder(call, block) : []);
    await store.setEntry(run.graph, period.key, { block, source, locality, written: fingerprintNow });
  }

  async #writeBlock(call: WriteCall, { period, month, points }: Written, replaces: string | null): Promise<string> {
    const { writes } = this.#dependencies;
    const block = await writeSummary(call, { period, month, points, replaces });
    void writes.audit?.record({ kind: 'write', chatId: 'orchestrator', tool: TOOL, targetUuids: [block] });
    writes.onApplied?.();
    return block;
  }
}

/** The blocks of the weeks, oldest first. */
function weekBlocks(entries: Readonly<Record<string, SummaryEntry>>): string[] {
  return Object.entries(entries)
    .filter(([key]) => key.includes('W'))
    .toSorted(([first], [second]) => (first < second ? -1 : 1))
    .flatMap(([, { block }]) => block ?? []);
}

/** A summary that still has lines in the graph, and whether the user has changed them. */
async function knownSummary(
  call: WriteCall,
  entry: SummaryEntry | undefined,
): Promise<{ entry: SummaryEntry; block: string; isTheirs: boolean } | null> {
  if (!entry?.block) return null;

  const { block, written } = entry;
  const lines = await linesUnder(call, block);
  if (lines.length === 0) return null;

  // A note that the user put under a line would go with it.
  const notes = await call.notes.reader.childBlocks(lines.map(({ id }) => id));
  return { entry, block, isTheirs: notes.length > 0 || writtenFingerprint(lines) !== written };
}
