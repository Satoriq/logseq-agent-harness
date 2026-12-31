import type { ImagePreferences } from '../../shared/markdown-renderer/types.ts';
import { isStoppedTurn } from './chat-status.ts';
import { PANEL_ROOT_ID } from '../../shared/dom/panel-root-constants.ts';
import { setActivityOpen } from './activity-disclosure.ts';
import type {
  ORCHESTRATOR_EVENT,
  OrchestratorEventPayloads,
} from '../../../../core/src/contracts/orchestrator-events.ts';
import { MS_PER_SECOND } from '../../../../core/src/shared/units.ts';
import type { ApiTimeoutWarning, EditorPort, TurnTrace } from '../../contracts/plugin-contracts.ts';
import type { ContextUse } from '../../shared/context-ring/index.ts';
import { animateOpening } from '../../shared/dom/animate-opening.ts';
import { createButton } from '../../shared/dom/buttons.ts';
import { createElement, DOM_ATTRIBUTE, updateElement } from '../../shared/dom/element.ts';
import { icon } from '../../shared/icon-library/index.ts';
import { formatElapsedTime } from '../chat-view-utils.ts';
import { traceUsage } from '../../../../core/src/observability/turn-traces.ts';
import { turnUsage, activityUsage, usageLabel } from '../turn-inspector/trace-labels.ts';
import { latestContext, TurnInspector } from '../turn-inspector/index.ts';
import { MarkdownStream } from '../../shared/markdown-renderer/index.ts';
import { AnswerView } from './answer-view.ts';
import { CHAT_ICON_SIZE_PX, RUN_CLASS, RUN_PHASE_CLASS, RUN_PHASE_LABEL, RUN_TEXT } from './chat-view-constants.ts';
import { pinAction } from './pin-reply.ts';
import type { PinReply } from './pin-reply.ts';
import { RunContext } from './run-context.ts';
import { RunSteps } from './run-steps.ts';
import { RunThinking } from './run-thinking.ts';
import { TimeoutWarning } from './timeout-warning.ts';
import type { ContinueWithoutTimeout } from './timeout-warning.ts';

type RunPhase = keyof typeof RUN_PHASE_CLASS;
type TurnEnd = OrchestratorEventPayloads[typeof ORCHESTRATOR_EVENT.turnEnd];
type RagContext = OrchestratorEventPayloads[typeof ORCHESTRATOR_EVENT.ragContext];

export type RunViewOptions = {
  doc: Document;
  editor: EditorPort;
  imagePreferences?: () => ImagePreferences;
  turnId: string | undefined;
  /** How the reply is made, for the line under it. */
  label: string;
  isDetailed: () => boolean;
  autoFoldActivity: () => boolean;
  showsThinking: () => boolean;
  showsActions: () => boolean;
  /** The gear that sets what the card shows. */
  settingsButton: HTMLButtonElement;
  /** A change card is waiting for you. */
  hasWaitingCard: () => boolean;
  /** The context popover is about to open. */
  onContextOpen: (run: RunView) => void;
  inspect?: (root: HTMLElement, id: string, usage: string) => void;
  onContextUse: (context: ContextUse) => void;
  /** Start a new chat from this reply, once it is stored. Never rejects. */
  onBranch: (replyId: string) => Promise<void>;
  onPin: PinReply | undefined;
};

function finishedPhase(reason: string): RunPhase {
  if (reason === 'end') return 'completed';

  return isStoppedTurn(reason) ? 'stopped' : 'failed';
}

/**
 * One running reply: the compact receipt of what it does, and the streamed answer beside it. The
 * answer is a neighbour from the beginning. It becomes visible with the first token, so streamed
 * prose never looks like part of the task receipt above it.
 */
export class RunView {
  readonly root: HTMLElement;
  readonly answer: AnswerView;
  readonly steps: RunSteps;
  readonly thinking: RunThinking;
  readonly context: RunContext;
  /** Changes go here, so a reply reads after what it did. */
  readonly slot: HTMLElement;
  readonly #options: RunViewOptions;
  readonly #head: HTMLButtonElement;
  readonly #state: HTMLElement;
  readonly #summary: HTMLElement;
  /** The detail below the run header. It folds, never the answer itself. */
  readonly #trace: HTMLElement;
  readonly #preview: HTMLElement;
  #previewStream = new MarkdownStream();
  readonly #status: HTMLElement;
  readonly #timer: ReturnType<typeof setInterval>;
  readonly #listeners = new AbortController();
  #inspector: TurnInspector | null = null;
  #timeoutWarning: TimeoutWarning | null = null;
  #turnId: string | undefined;
  #label: string;
  #phase: RunPhase = 'working';
  /** What's happening, or null to say it from the phase. */
  #word: string | null = RUN_TEXT.starting;
  #isAction = false;
  #startedAt = Date.now();
  #text = '';
  /** Cloud-safe source labels that the orchestrator actually supplied to this answer. */
  #sources: RagContext['sources'] = [];

  constructor(options: RunViewOptions) {
    const { doc } = options;
    this.#options = options;
    this.#turnId = options.turnId;
    this.#label = options.label;
    this.answer = new AnswerView(doc, options.editor, options.imagePreferences);
    this.answer.root.hidden = true;
    this.steps = new RunSteps(doc, {
      isDetailed: options.isDetailed,
      showsThinking: options.showsThinking,
      showsActions: options.showsActions,
      inspect:
        options.inspect &&
        ((usage) => {
          if (this.#turnId) options.inspect?.(this.root, this.#turnId, usage);
        }),
    });
    this.thinking = new RunThinking(doc, (thought) => {
      this.steps.addThought(thought);
      this.#revealThinking();
    });
    this.context = new RunContext(doc, () => options.onContextOpen(this));
    this.#state = createElement(doc, 'span', { className: RUN_CLASS.state, text: RUN_TEXT.working });
    this.#summary = createElement(doc, 'span', { className: RUN_CLASS.summary, text: RUN_TEXT.startingTask });
    this.#head = this.#createHead();
    this.#trace = createElement(doc, 'div', {
      className: RUN_CLASS.trace,
      children: [this.steps.root],
    });
    this.#preview = createElement(doc, 'div', { className: RUN_CLASS.preview });
    this.#preview.hidden = true;
    this.slot = createElement(doc, 'div', { className: RUN_CLASS.slot });
    this.#status = createElement(doc, 'div', {
      className: RUN_CLASS.status,
      attributes: { [DOM_ATTRIBUTE.role]: 'status', [DOM_ATTRIBUTE.ariaLive]: 'polite' },
    });
    this.root = this.#createRoot();
    this.#timer = setInterval(() => this.paintStatus(), MS_PER_SECOND);
    this.paintStatus();
  }

  get hasText(): boolean {
    return this.#text !== '';
  }

  get turnId() {
    return this.#turnId;
  }
  get awaitingStart(): boolean {
    return this.#turnId === undefined;
  }

  /** True when `turnId` is this run's. A run that started without an id takes the first one it is asked about. */
  claims(turnId: string | undefined): boolean {
    if (turnId === undefined) return true;

    this.#turnId ??= turnId;
    return this.#turnId === turnId;
  }

  begin(label: string, startedAt?: number): void {
    this.#label = label;
    if (startedAt !== undefined) this.#startedAt = startedAt;

    this.#setPhase('working');
  }

  setWord(word: string | null, isAction = false): void {
    this.#isAction = isAction;
    this.#word = word;
    this.paintStatus();
  }

  /** A Claude pass can still turn into a tool update. Keep it inside the card until classified. */
  previewText(text: string): void {
    if (!text) {
      this.#previewStream = new MarkdownStream();
      this.#preview.replaceChildren();
      this.#preview.hidden = true;
      if (!this.root.classList.contains(RUN_CLASS.hasTrace) && !this.slot.childElementCount) this.#head.disabled = true;

      return;
    }

    if (this.#preview.hidden) {
      if (this.#options.showsThinking()) this.#head.disabled = false;

      this.setWord(RUN_TEXT.writingResponse);
    }

    this.#preview.hidden = false;
    const { doc, editor } = this.#options;
    this.#previewStream.append(this.#preview, { doc, editor, sources: this.#sources }, text);
  }

  addText(text: string): void {
    this.steps.fold();
    this.thinking.endPass();
    this.#text += text;
    this.answer.appendMarkdown(text, this.#sources);
    this.setWord(null);
  }

  noteSources({ sources, message }: RagContext): void {
    this.#sources = sources;
    if (this.hasText) return;

    const withoutSources = message ? RUN_TEXT.withoutNotes : RUN_TEXT.searchingNotes;
    this.setWord(sources.length > 0 ? RUN_TEXT.usingSources(sources.length) : withoutSources);
  }

  startStep(step: Parameters<RunSteps['start']>[0]): void {
    this.thinking.endPass();
    this.#revealTrace();
    this.setWord(this.steps.start(step), true);
  }

  /** A notice or an error belongs to this run: it goes above the status line. */
  insertNotice(notice: HTMLElement, { isFailure = false } = {}): void {
    this.steps.fold();

    if (isFailure) {
      // An error can be the only detail when the provider fails before the first step.
      this.#head.disabled = false;
      this.#setPhase('failed');
      this.paintStatus();
    }

    this.root.insertBefore(notice, this.#status);
  }

  /** Shows the turn's timing; it sits above tool labels and thinking, useful even before the first event. */
  showTrace(trace: TurnTrace): void {
    this.#revealTrace();

    if (!this.#inspector) {
      this.#inspector = new TurnInspector(this.#options.doc);
      this.#trace.prepend(this.#inspector.root);
    }

    this.#inspector.render(trace);
    const counts = turnUsage(trace);
    this.steps.setUsage(activityUsage(counts), usageLabel(counts));
    const context = latestContext(trace);
    if (!context) return;

    this.context.show(context);
    this.#options.onContextUse(context);
  }

  showTimeoutWarning(warning: ApiTimeoutWarning, continueTurn: ContinueWithoutTimeout): void {
    if (this.#timeoutWarning) return;

    this.#timeoutWarning = new TimeoutWarning(this.#options.doc, warning, continueTurn);
    this.root.insertBefore(this.#timeoutWarning.root, this.#status);
  }

  showTimeoutContinued(): void {
    this.#timeoutWarning?.showContinued();
  }

  /** The turn ended. `endedAt` is the event's own time, for a turn drawn again later. */
  finish({ elapsedMs, stopReason = 'end', fast, usage, messageId }: TurnEnd, endedAt: number): void {
    this.#setElapsed(elapsedMs, endedAt);

    this.answer.showMarkdown(this.#text, this.#sources);
    this.#end(finishedPhase(stopReason));
    this.#showUsage(usage, stopReason);
    this.steps.settle(this.#elapsedMs());

    if (stopReason === 'end' && this.#options.autoFoldActivity() && !this.#options.hasWaitingCard()) {
      setActivityOpen(this.root, this.#head, false);
    }

    this.answer.showFooter({
      details: [this.#label, formatElapsedTime(this.#elapsedMs()), stopReason === 'end' ? '' : stopReason],
      text: this.#text,
      isFast: fast === true,
      sources: this.#sources,
      onBranch: messageId === undefined ? undefined : () => this.#options.onBranch(messageId),
      onPin: pinAction(this.#options.onPin, messageId),
    });
  }

  #showUsage(usage: TurnEnd['usage'], stopReason: TurnEnd['stopReason']): void {
    const counts = traceUsage(usage);
    const totals = activityUsage(counts);

    if (totals || (this.#options.inspect && this.#turnId && stopReason === 'end')) {
      this.#revealTrace();
      this.steps.setUsage(totals ?? RUN_TEXT.inspect, usageLabel(counts));
    }
  }

  /** A run without turn.end belongs to an orchestrator process that no longer exists. */
  interrupt(): void {
    this.#end('stopped');
    this.steps.settle();
    this.answer.showFooter({ details: [this.#label, RUN_TEXT.interrupted], text: RUN_TEXT.emptyAnswer });
  }

  /** Nothing follows this run any more; what it drew stays until the chat is drawn again. */
  detach(): void {
    clearInterval(this.#timer);
  }

  destroy(): void {
    this.detach();
    this.context.close();
    this.#listeners.abort();
  }

  /** What the card shows was changed in its settings. */
  refreshActivity(): void {
    if (this.thinking.hasThoughts) this.#revealThinking();

    if (this.#isAction) this.paintStatus();

    this.steps.update(this.#phase === 'completed' ? this.#elapsedMs() : undefined);
  }

  paintStatus(): void {
    const isRunning = this.#phase === 'working' || this.#phase === 'review';
    if (isRunning) this.#setPhase(this.#options.hasWaitingCard() ? 'review' : 'working');

    const phase = RUN_PHASE_LABEL[this.#phase];
    const activity = this.#activityText();
    const detail = activity === phase ? '' : activity;
    // Seconds ticking up is how you can tell a slow model from a stuck one.
    const summary = isRunning ? [detail, formatElapsedTime(this.#elapsedMs())].filter(Boolean).join(' · ') : detail;
    updateElement(this.#summary, { text: summary });
    // The header is the terminal receipt. A second status line below it only
    // duplicates "Completed · Response ready" and used to expose an old
    // native-model progress notice after the answer arrived.
    updateElement(this.#status, { hidden: !isRunning });
    // This is a polite live region. Do not churn a timer into it every second: screen readers
    // should hear state changes, not an ever-growing queue of elapsed-time announcements.
    const announcement = detail ? `${phase}: ${detail}` : phase;
    if (isRunning && this.#status.textContent !== announcement) updateElement(this.#status, { text: announcement });
  }

  /** Keeps the prominent run state and the screen-reader status in sync without exposing reasoning. */
  #activityText(): string {
    switch (this.#phase) {
      case 'review':
        return RUN_TEXT.reviewChange;
      case 'completed':
        return this.hasText ? RUN_TEXT.responseReady : RUN_TEXT.taskComplete;
      case 'failed':
        return RUN_TEXT.taskFailed;
      case 'stopped':
        return RUN_TEXT.taskStopped;
      case 'working':
        return this.#workingText();
    }
  }

  #elapsedMs(): number {
    return Date.now() - this.#startedAt;
  }

  #end(phase: RunPhase): void {
    this.detach();
    this.root.classList.remove(RUN_CLASS.streaming);
    if (this.slot.childElementCount) this.#head.disabled = false;

    this.#setPhase(phase);
    this.paintStatus();
  }

  #setPhase(phase: RunPhase): void {
    this.#phase = phase;
    this.root.classList.remove(...Object.values(RUN_PHASE_CLASS));
    this.root.classList.add(RUN_PHASE_CLASS[phase]);
    updateElement(this.root, { dataset: { state: phase } });
    updateElement(this.#state, { text: RUN_PHASE_LABEL[phase] });
  }

  /** Reveal task detail only when an actual milestone is available to inspect. */
  #revealTrace(): void {
    this.root.classList.add(RUN_CLASS.hasTrace);
    this.#head.disabled = false;
  }

  /** Hidden thinking must not open an empty detail area. */
  #revealThinking(): void {
    if (this.#options.showsThinking()) this.#revealTrace();
  }

  #createHead(): HTMLButtonElement {
    const { doc } = this.#options;
    const head = createButton(doc, {
      className: RUN_CLASS.head,
      title: RUN_TEXT.headTitle,
      // The detail area is created eagerly but remains absent until the run has something useful
      // to show. A blank divider and chevron read like broken UI while the model is still starting.
      disabled: true,
      content: [
        createElement(doc, 'span', { className: RUN_CLASS.marker, attributes: { [DOM_ATTRIBUTE.ariaHidden]: 'true' } }),
        this.#state,
        this.#summary,
        this.steps.count,
        icon(doc, 'chevron', CHAT_ICON_SIZE_PX.chevron),
      ],
      onClick: () => this.#toggle(),
    });
    return head;
  }

  #toggle(): void {
    const isOpen = !this.root.classList.contains(RUN_CLASS.open);
    animateOpening(this.root, 'section', () => setActivityOpen(this.root, this.#head, isOpen));
  }

  #createRoot(): HTMLElement {
    const { doc } = this.#options;
    const header = createElement(doc, 'header', {
      className: RUN_CLASS.header,
      children: [this.#head, this.#options.settingsButton, this.context.button],
    });
    const root = createElement(doc, 'section', {
      className: RUN_CLASS.root,
      attributes: { [DOM_ATTRIBUTE.ariaLabel]: RUN_TEXT.activity },
      children: [header, this.#trace, this.#preview, this.slot, this.#status],
    });
    setActivityOpen(root, this.#head, doc.getElementById(PANEL_ROOT_ID)?.dataset.activityCollapsed !== 'true');
    return root;
  }
  #setElapsed(elapsedMs: number | undefined, endedAt: number) {
    if (elapsedMs !== undefined && elapsedMs >= 0) this.#startedAt = Date.now() - elapsedMs;
    else if (Number.isFinite(endedAt) && endedAt >= this.#startedAt) {
      this.#startedAt = Date.now() - (endedAt - this.#startedAt);
    }
  }
  #workingText(): string {
    if (this.#isAction && !this.#options.showsActions()) return RUN_TEXT.working;

    return this.#word ?? (this.hasText ? RUN_TEXT.writingResponse : RUN_TEXT.working);
  }
}
