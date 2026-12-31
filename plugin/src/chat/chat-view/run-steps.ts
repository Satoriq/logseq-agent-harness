import type { OrchestratorEventPayloads } from '../../../../core/src/contracts/orchestrator-events.ts';
import type { ORCHESTRATOR_EVENT } from '../../../../core/src/contracts/orchestrator-events.ts';
import { animateOpening } from '../../shared/dom/animate-opening.ts';
import { createButton } from '../../shared/dom/buttons.ts';
import { classNames } from '../../shared/dom/class-names.ts';
import { setChildren, createElement, DOM_ATTRIBUTE, setAttributes, updateElement } from '../../shared/dom/element.ts';
import { icon } from '../../shared/icon-library/index.ts';
import type { IconName } from '../../shared/icon-library/index.ts';
import { formatElapsedTime, showsAsChange, stepWords } from '../chat-view-utils.ts';
import { CHAT_ICON_SIZE_PX, CHAT_VIEW_CLASS, RUN_CLASS, RUN_TEXT, STEPS_CLASS } from './chat-view-constants.ts';
import { StepGroup } from './step-group.ts';
import type { Step } from './step-rows.ts';

/** Fixed orchestrator tool names get a quiet, recognisable symbol; note/model text never chooses SVG. */
const ACTION_ICONS: readonly (readonly [RegExp, IconName])[] = [
  [/^subagent /u, 'chat'],
  [/^kraken /u, 'kraken'],
  [/^planner /u, 'plan'],
  [/backlink|link|reference/u, 'link'],
  [/search|find|query|lookup|retrieve/u, 'search'],
  [/read|get|open|page|block/u, 'page'],
  [/list|tree/u, 'list'],
  [/save|export/u, 'save'],
  [/write|edit|update|create|insert/u, 'pencil'],
  [/web|browse/u, 'globe'],
];

type ToolStart = OrchestratorEventPayloads[typeof ORCHESTRATOR_EVENT.toolStart];
type ToolEnd = OrchestratorEventPayloads[typeof ORCHESTRATOR_EVENT.toolEnd];

function stepIconName(name: string, verb: string): IconName {
  const action = `${name} ${verb}`.toLowerCase();
  return ACTION_ICONS.find(([pattern]) => pattern.test(action))?.[1] ?? 'bolt';
}

function outcomeText(rest: string, { ok, hiddenCount = 0, summary = 'failed' }: ToolEnd): string {
  if (!ok) return `${rest}: ${summary}`;

  return hiddenCount > 0 ? `${rest}${RUN_TEXT.hiddenByPrivacy(hiddenCount)}` : rest;
}

export type RunStepsOptions = {
  isDetailed: () => boolean;
  showsThinking: () => boolean;
  showsActions: () => boolean;
  /** Absent when nothing can say what was sent to the model. */
  inspect?: ((usage: string) => void) | undefined;
};

/**
 * What a run did, in order: its tool actions, with the model's thoughts between them. The actions stay open while they
 * are current. When the run is over, all of it folds to one line.
 */
export class RunSteps {
  readonly root: HTMLElement;
  /** How many actions there were, for the run's header. */
  readonly count: HTMLElement;
  readonly #doc: Document;
  readonly #options: RunStepsOptions;
  readonly #head: HTMLButtonElement;
  readonly #body: HTMLElement;
  readonly #tokens: HTMLElement;
  readonly #groups: StepGroup[] = [];
  readonly #calls = new Map<string, { step: Step; group: StepGroup }>();
  #hasThoughts = false;
  /** The next action starts a group of its own, because a thought came after the last one. */
  #isGroupOver = true;
  /** Tool actions are the most recent visible activity in this run. */
  #isCurrent = false;
  #isRunning = true;
  /** You opened or closed the steps yourself: don't fold them for you. */
  #isTouched = false;
  #usage: string | null = null;
  #elapsedMs?: number;

  constructor(doc: Document, options: RunStepsOptions) {
    const { inspect } = options;
    this.#doc = doc;
    this.#options = options;
    this.count = createElement(doc, 'span', { className: RUN_CLASS.count });
    this.#tokens = inspect
      ? createButton(doc, {
          className: STEPS_CLASS.tokens,
          title: RUN_TEXT.inspect,
          content: [],
          onClick: () => inspect(this.#usage ?? ''),
        })
      : createElement(doc, 'div', { className: STEPS_CLASS.tokens });
    this.#tokens.hidden = true;
    this.#body = createElement(doc, 'div', { className: STEPS_CLASS.body });
    this.#head = createButton(doc, {
      className: STEPS_CLASS.head,
      title: RUN_TEXT.stepsTitle,
      content: [],
      onClick: () => {
        this.#isTouched = true;
        const isExpanded = this.root.classList.contains(STEPS_CLASS.expanded);
        animateOpening(this.root, 'section', () => this.#setExpanded(!isExpanded));
      },
    });
    updateElement(this.#head, { hidden: true });
    setAttributes(this.#head, { [DOM_ATTRIBUTE.ariaExpanded]: 'false' });
    this.root = createElement(doc, 'div', {
      className: STEPS_CLASS.root,
      children: [this.#head, this.#tokens, this.#body],
    });
  }

  get #showsThoughts(): boolean {
    return this.#hasThoughts && this.#options.showsThinking();
  }

  setUsage(usage: string | null, exact: string | null): void {
    if (!usage || this.#usage === (exact ?? usage) || (usage === RUN_TEXT.inspect && this.#usage)) return;

    this.#usage = exact ?? usage;
    updateElement(this.#tokens, {
      text: usage,
      hidden: false,
      title: this.#tokens.tagName === 'BUTTON' ? `Inspect turn context · ${RUN_TEXT.usageTitle}` : RUN_TEXT.usageTitle,
    });
    this.update();
  }

  /** Adds a running action. Returns what it does in words. */
  start({ callId, name, label }: ToolStart): string {
    const { verb, rest } = stepWords(label ?? (name || 'working'));
    const words = [verb, rest].filter(Boolean).join(' ');
    const step = this.#createStep({ name, verb, rest, words });
    const group = this.#currentGroup();
    group.add(step);
    this.#calls.set(callId, { step, group });
    this.#isCurrent = true;
    this.update();
    return words;
  }

  end(result: ToolEnd): void {
    const call = this.#calls.get(result.callId);
    if (!call) return;

    const { step, group } = call;

    if ((step.name === 'web_search' || step.name === 'WebFetch') && result.label) {
      step.rest = stepWords(result.label).rest;
    }

    step.outcome = outcomeText(step.rest, result);
    step.text.toggleAttribute('data-notice', !result.ok || (result.hiddenCount ?? 0) > 0);
    step.state = result.ok ? 'success' : 'failure';
    step.row.classList.toggle(STEPS_CLASS.failed, !result.ok);
    // One that failed before it got to a card has no other place to say so.
    if (!result.ok) step.row.classList.remove(STEPS_CLASS.shownAsChange);

    group.render();
    this.update();
  }

  /** Puts a thought after what the run did so far. */
  addThought(thought: HTMLElement): void {
    this.#body.append(thought);
    this.#hasThoughts = true;
    this.#isGroupOver = true;
    this.#isCurrent = false;
    this.update();
  }

  /** A card, status, or response supersedes the previously visible actions. */
  fold(): void {
    if (!this.#isCurrent) return;

    this.#isCurrent = false;
    this.#syncVisibility();
  }

  /** The run is over: a one-line receipt stays, with the time when it finished normally. */
  settle(elapsedMs?: number): void {
    this.#isCurrent = false;
    this.#isRunning = false;
    this.update(elapsedMs);
  }

  update(elapsedMs = this.#elapsedMs): void {
    this.#elapsedMs = elapsedMs;
    const shown = this.#groups.flatMap((group) => group.shown);
    const failedCount = shown.filter(({ state }) => state === 'failure').length;
    this.root.classList.toggle(STEPS_CLASS.detailed, this.#options.isDetailed());
    const isEmpty = shown.length === 0 && !this.#showsThoughts;
    const isHidden = isEmpty && !this.#usage;
    this.#head.disabled = isEmpty || (!this.#options.showsActions() && !this.#showsThoughts);
    updateElement(this.#head, { hidden: isHidden });
    const count = shown.length === 0 ? '' : RUN_TEXT.actionCount(shown.length);
    updateElement(this.count, { text: count });
    if (isHidden) return;

    const summary = activitySummary(elapsedMs, count, failedCount);
    setChildren(this.#head, [
      createElement(this.#doc, 'span', { text: summary }),
      !isEmpty && icon(this.#doc, 'chevron', CHAT_ICON_SIZE_PX.chevron),
    ]);
    this.#syncVisibility();
  }

  #createStep({ name, verb, rest, words }: { name: string; verb: string; rest: string; words: string }): Step {
    const stepIcon = icon(this.#doc, stepIconName(name, verb), CHAT_ICON_SIZE_PX.step);
    stepIcon.classList.add(STEPS_CLASS.icon);
    const text = createElement(this.#doc, 'span', { className: STEPS_CLASS.text, text: rest });
    const toggle = createButton(this.#doc, {
      className: STEPS_CLASS.toggle,
      label: RUN_TEXT.showMore,
      onClick: () => {
        const expanded = text.toggleAttribute('data-expanded');
        toggle.textContent = expanded ? RUN_TEXT.showLess : RUN_TEXT.showMore;
        setAttributes(toggle, { 'aria-expanded': String(expanded) });
      },
    });
    toggle.hidden = true;
    setAttributes(toggle, { 'aria-expanded': 'false' });

    const measure = () => {
      toggle.hidden =
        text.hasAttribute('data-notice') ||
        (!text.hasAttribute('data-expanded') && text.scrollHeight <= text.clientHeight);
    };

    new ResizeObserver(measure).observe(text);
    new MutationObserver(measure).observe(text, { childList: true, attributeFilter: ['data-notice'] });
    const row = createElement(this.#doc, 'div', {
      className: classNames(STEPS_CLASS.runningStep, { [STEPS_CLASS.shownAsChange]: showsAsChange(name) }),
      title: words,
      children: [stepIcon, createElement(this.#doc, 'b', { className: STEPS_CLASS.verb, text: verb }), text, toggle],
    });
    const groupName = name === 'get_page' ? 'get_pages' : name;
    return { row, text, rest, name: groupName, verb, outcome: rest, state: 'running' };
  }

  #currentGroup(): StepGroup {
    const current = this.#groups.at(-1);
    if (current && !this.#isGroupOver) return current;

    const group = new StepGroup(this.#doc);
    this.#groups.push(group);
    this.#body.append(group.root);
    this.#isGroupOver = false;
    return group;
  }

  /** Keeps the actions you are watching open, then folds them as soon as work moves on. Thoughts stay until the end. */
  #syncVisibility(): void {
    const isDetailed = this.#options.isDetailed();
    const current = this.#isCurrent ? this.#groups.at(-1) : undefined;

    for (const group of this.#groups) {
      group.update({
        isSplit: this.#hasThoughts,
        isOpen: isDetailed || group === current,
        only: this.#groups.length === 1,
      });
    }

    const isFollowed = this.#isCurrent || (this.#isRunning && this.#showsThoughts);
    if (!this.#isTouched) this.#setExpanded(isDetailed || isFollowed);
  }

  #setExpanded(isExpanded: boolean): void {
    this.root.classList.toggle(STEPS_CLASS.expanded, isExpanded);
    this.root.classList.toggle(CHAT_VIEW_CLASS.collapsed, !isExpanded);
    setAttributes(this.#head, { [DOM_ATTRIBUTE.ariaExpanded]: String(isExpanded) });
  }
}

function activitySummary(elapsedMs: number | undefined, count: string, failedCount: number) {
  return (
    [
      elapsedMs === undefined ? '' : RUN_TEXT.activityDuration(formatElapsedTime(elapsedMs)),
      count,
      failedCount === 0 ? '' : RUN_TEXT.failedCount(failedCount),
    ]
      .filter(Boolean)
      .join(' · ') || 'Activity'
  );
}
