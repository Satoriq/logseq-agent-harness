import { ORCHESTRATOR_EVENT, isApprovalEvent } from '../../../../core/src/contracts/orchestrator-events.ts';
import { LIMIT_ACTION, UNDONE_DETAIL } from '../../../../core/src/contracts/approval.ts';
import type { ApprovalBannedReviewItem } from '../../../../core/src/contracts/approval.ts';
import { createButton } from '../../shared/dom/buttons.ts';
import { createElement, DOM_ATTRIBUTE, setAttributes } from '../../shared/dom/element.ts';
import { shortcutLabel } from '../../shared/dom/system.ts';
import { icon } from '../../shared/icon-library/index';
import type { OrchestratorClient, CardAnswer } from '../../transport/orchestrator-client/index';
import type { ApprovalView, OrchestratorEvent } from '../../contracts/plugin-contracts';
import { ApprovalCard } from './approval-card.ts';
import { preformatted } from './approval-card-preview.ts';
import { applyLabel, canUndo, sendingState, type CardDecision } from './approval-card-view.ts';
import { APPROVAL_CLASS, APPROVAL_TEXT, CARD_ICON_SIZE } from './approval-cards-constants.ts';
import { ApprovalGroup } from './approval-group.ts';
import type { ApprovalResolution, ChangeCardsOptions, PendingApproval } from './types';

export type { ChangeCardsOptions, PendingApproval } from './types';
export { COLLAPSE_MS } from './approval-cards-constants.ts';
export { scrollParent } from './card-scrolling.ts';

/** A banned-words card's answers so far; Send waits until every block has one. */
type BannedChoices = { isSingle: boolean; accepted: Map<string, boolean>; onChoice: () => void };

/**
 * Change cards: one per proposed write.
 * - Manual: Reject / Apply / "Apply all" (this and every further change in this answer).
 *   A question for a cloud model is No / Yes, with its text folded. Neither that nor a change
 *   you spoke offers "Apply all": each answer covers only itself.
 * - Auto (autoApply, or after "Apply all"): progress ("Applying in 2s…", "7/25") and Abort.
 * - Memory saved without asking: one line, "Remembered: …", with Undo. It stays out of groups, so it is always seen.
 * - An applied change that Logseq can take back exactly gets Undo on its line; two or more also get "Undo all".
 * - A finished card folds after 1 s when live and starts folded in a saved chat.
 * - Two or more cards in one answer sit in a group (see approval-group.ts).
 */
export class ChangeCards {
  readonly #doc: Document;
  readonly #orchestrator: () => OrchestratorClient | null;
  readonly #onChange: () => void;
  readonly #applyAllTitle: string;
  readonly #onPendingChange: (cards: readonly PendingApproval[]) => void;
  readonly #dismissFinished: boolean;
  readonly #cards = new Map<string, ApprovalCard>();
  readonly #groups = new WeakMap<HTMLElement, ApprovalGroup>();

  constructor(options: ChangeCardsOptions) {
    this.#doc = options.doc;
    this.#orchestrator = options.orchestrator;
    this.#onChange = options.onChange;
    this.#applyAllTitle = options.applyAllHint ?? APPROVAL_TEXT.applyAllTitle;
    this.#onPendingChange = options.onPendingChange ?? (() => undefined);
    this.#dismissFinished = options.dismissFinished === true;
  }

  /** Unresolved card states for the tab and the running answer. */
  pending(): readonly PendingApproval[] {
    return [...this.#cards.values()].flatMap((card) => card.pendingSnapshot() ?? []);
  }

  /** Shows a card for a new approval (or a pending one after a reload). */
  show(approval: ApprovalView, container: HTMLElement): void {
    if (this.#cards.has(approval.id)) return;

    const card = new ApprovalCard(this.#doc, approval, this.#groupFor(approval, container));
    this.#cards.set(approval.id, card);
    this.#addAnswers(card);
    card.group.refreshSummary();
    this.#notifyPending();
    this.#onChange();
  }

  /** Handles approval.* events. Returns true if the event was one of ours. */
  onEvent(event: OrchestratorEvent, container: () => HTMLElement, source: 'live' | 'history' = 'live'): boolean {
    if (!isApprovalEvent(event)) return false;

    switch (event.type) {
      case ORCHESTRATOR_EVENT.approvalRequest:
        this.show(event.data, container());
        break;
      case ORCHESTRATOR_EVENT.approvalApplying:
        this.#onApplying(event.data.id);
        break;
      case ORCHESTRATOR_EVENT.approvalProgress:
        this.#cards.get(event.data.id)?.showProgress(event.data.done, event.data.total);
        break;
      case ORCHESTRATOR_EVENT.approvalResolved:
        this.#onResolved(event.data, source === 'history');
        break;
      case ORCHESTRATOR_EVENT.approvalUndoable:
        this.#offerUndo(event.data.id, source === 'history');
        break;
    }

    return true;
  }

  /** Answers yes to the oldest card still waiting. False if there's none. */
  applyWaiting(): boolean {
    for (const card of this.#cards.values()) {
      const applyButton = card.waitingApplyButton();

      if (applyButton) {
        applyButton.click();
        return true;
      }
    }

    return false;
  }

  /** Takes a finished card off the screen. */
  removeFinished(id: string): void {
    const card = this.#cards.get(id);
    if (!card || card.outcome === null) return;

    this.#cards.delete(id);
    card.root.remove();
    card.group.remove(card);
  }

  clear(): void {
    for (const card of this.#cards.values()) card.stop();
    this.#cards.clear();
    this.#notifyPending();
  }

  #notifyPending(): void {
    this.#onPendingChange(this.pending());
  }

  #groupFor({ undoable }: ApprovalView, container: HTMLElement): ApprovalGroup {
    const existing = this.#groups.get(container);
    if (existing?.root.isConnected && undoable !== true) return existing;

    const group: ApprovalGroup = new ApprovalGroup(this.#doc, () => this.#undoAll(group));
    container.append(group.root);
    if (undoable !== true) this.#groups.set(container, group);

    return group;
  }

  /** Card buttons never reach the card's head line, which opens and closes it. */
  #answerButton(className: string, text: { label: string; title: string }, onClick: () => void): HTMLButtonElement {
    return createButton(this.#doc, { className, ...text, stopsPropagation: true, onClick });
  }

  #addAnswers(card: ApprovalCard): void {
    const { view } = card;
    if (view.undoable === true) card.moveActionsToTop();
    else if (view.auto === true) this.#addAbort(card);
    else if (view.body.kind === 'banned') this.#addBannedAnswers(card, view.body.items);
    else if (card.kind === 'limit') this.#addLimitAnswers(card);
    else if (card.kind === 'consult') this.#addConsultAnswers(card);
    else if (card.kind === 'outside') this.#addOutsideAnswers(card);
    else this.#addChangeAnswers(card);
  }

  /** An automatic change: progress on its head line, and Abort while it can still help. */
  #addAbort(card: ApprovalCard): void {
    const abort = this.#answerButton(APPROVAL_CLASS.reject, APPROVAL_TEXT.action.abort, () =>
      this.#submitAnswer(card, 'abort'),
    );
    card.addActions([abort]);
    card.moveActionsToTop();
    const graceMs = card.view.graceMs ?? 0;
    if (graceMs > 0) card.startCountdown(graceMs);
  }

  #addLimitAnswers(card: ApprovalCard): void {
    const { action } = APPROVAL_TEXT;
    const { tool } = card.view;
    // A generic Apply shortcut must never authorize another paid request.
    card.addActions([
      this.#answerButton(APPROVAL_CLASS.reject, tool === LIMIT_ACTION.read ? action.skip : action.stop, () =>
        this.#submitAnswer(card, 'reject'),
      ),
      this.#answerButton(
        APPROVAL_CLASS.apply,
        tool === LIMIT_ACTION.rounds ? action.continueRounds : action.retry,
        () => this.#submitAnswer(card, 'apply'),
      ),
    ]);
  }

  #addConsultAnswers(card: ApprovalCard): void {
    const { action } = APPROVAL_TEXT;
    const yes = this.#answerButton(APPROVAL_CLASS.apply, action.yes, () => this.#submitAnswer(card, 'apply'));
    card.addActions(
      [this.#answerButton(APPROVAL_CLASS.reject, action.no, () => this.#submitAnswer(card, 'reject')), yes],
      yes,
    );
  }

  /** No keyboard shortcut: what a tool of another service does can't be undone here. */
  #addOutsideAnswers(card: ApprovalCard): void {
    const { action } = APPROVAL_TEXT;
    card.addActions([
      this.#answerButton(APPROVAL_CLASS.reject, action.keepHere, () => this.#submitAnswer(card, 'reject')),
      card.view.offersChat
        ? this.#answerButton(APPROVAL_CLASS.applyAll, action.sendOutForChat, () =>
            this.#submitAnswer(card, 'apply-chat'),
          )
        : null,
      this.#answerButton(APPROVAL_CLASS.apply, action.sendOut, () => this.#submitAnswer(card, 'apply')),
    ]);
  }

  #addChangeAnswers(card: ApprovalCard): void {
    const { view } = card;

    if (view.tool.startsWith('claude_')) {
      const answers = view.tool === 'claude_AskUserQuestion' ? APPROVAL_TEXT.question : APPROVAL_TEXT.request;
      card.addActions([
        this.#answerButton(APPROVAL_CLASS.reject, answers.decline, () => this.#submitAnswer(card, 'reject')),
        this.#answerButton(APPROVAL_CLASS.apply, answers.accept, () => this.#submitAnswer(card, 'apply')),
      ]);
      return;
    }

    const { action } = APPROVAL_TEXT;
    const reject = this.#answerButton(APPROVAL_CLASS.reject, view.offersChat ? action.denyChange : action.reject, () =>
      this.#submitAnswer(card, 'reject'),
    );
    const apply = this.#answerButton(
      APPROVAL_CLASS.apply,
      {
        label: view.offersChat ? action.allow : applyLabel(view.tool),
        title: action.applyTitle(shortcutLabel(this.#doc, 'Enter')),
      },
      () => this.#submitAnswer(card, 'apply'),
    );
    const links = view.offersLinks
      ? this.#answerButton(APPROVAL_CLASS.applyAll, action.allowLinks, () => this.#submitAnswer(card, 'apply-chat'))
      : null;
    card.addActions([reject, links, this.#widerAnswer(card), apply], apply);
  }

  /** The answer that covers more than this change: "Allow for this chat", "Apply all" or none. */
  #widerAnswer(card: ApprovalCard): HTMLButtonElement | null {
    const { action } = APPROVAL_TEXT;

    if (card.view.offersChat) {
      return this.#answerButton(APPROVAL_CLASS.applyAll, action.allowForChat, () =>
        this.#submitAnswer(card, 'apply-chat'),
      );
    }

    if (card.view.alwaysAsk) return null;

    return this.#answerButton(APPROVAL_CLASS.applyAll, { label: action.applyAll, title: this.#applyAllTitle }, () =>
      this.#submitAnswer(card, 'apply-all'),
    );
  }

  /**
   * A banned-words card: each block gets Deny or Accept. One block is answered by its own click;
   * with several, Send waits until every block has an answer (or use Deny all / Accept all).
   * Abort question stops the whole question. None of these is Apply, so ⌘↩ never accepts.
   */
  #addBannedAnswers(card: ApprovalCard, items: readonly ApprovalBannedReviewItem[]): void {
    const { action } = APPROVAL_TEXT;
    const allIds = items.map((item) => item.id);
    const choices: BannedChoices = { isSingle: items.length === 1, accepted: new Map(), onChoice: () => undefined };
    const send = createButton(this.#doc, {
      className: APPROVAL_CLASS.banSend,
      ...action.send,
      disabled: true,
      stopsPropagation: true,
      onClick: () =>
        this.#submitAnswer(card, 'apply', { accepted: allIds.filter((id) => choices.accepted.get(id) === true) }),
    });

    choices.onChoice = () => {
      send.disabled = choices.accepted.size < items.length;
    };

    card.bannedList?.append(...items.map((item) => this.#bannedItem(card, item, choices)));
    const abort = this.#answerButton(APPROVAL_CLASS.banAbort, action.abortQuestion, () =>
      this.#submitAnswer(card, 'abort'),
    );

    if (choices.isSingle) {
      card.addActions([abort]);
      return;
    }

    card.addActions([
      abort,
      this.#answerButton(APPROVAL_CLASS.reject, action.denyAll, () => this.#submitAnswer(card, 'reject')),
      this.#answerButton(APPROVAL_CLASS.applyAll, action.acceptAll, () =>
        this.#submitAnswer(card, 'apply', { accepted: allIds }),
      ),
      send,
    ]);
  }

  #bannedItem(card: ApprovalCard, item: ApprovalBannedReviewItem, choices: BannedChoices): HTMLElement {
    const { action } = APPROVAL_TEXT;
    const row = createElement(this.#doc, 'div', { className: APPROVAL_CLASS.banItem });

    const choose = (accepted: boolean): void => {
      if (choices.isSingle) {
        this.#submitAnswer(card, accepted ? 'apply' : 'reject', { accepted: accepted ? [item.id] : [] });
        return;
      }

      choices.accepted.set(item.id, accepted);
      setAttributes(deny, { [DOM_ATTRIBUTE.ariaPressed]: String(!accepted) });
      setAttributes(accept, { [DOM_ATTRIBUTE.ariaPressed]: String(accepted) });
      row.classList.toggle(APPROVAL_CLASS.banAccepted, accepted);
      row.classList.toggle(APPROVAL_CLASS.banDenied, !accepted);
      choices.onChoice();
    };

    const deny = this.#answerButton(APPROVAL_CLASS.banDeny, action.deny, () => choose(false));
    const accept = this.#answerButton(APPROVAL_CLASS.banAccept, action.accept, () => choose(true));
    const choiceRow = createElement(this.#doc, 'div', {
      className: APPROVAL_CLASS.banChoice,
      children: [deny, accept],
    });
    card.addChoiceRow(choiceRow);
    row.append(
      preformatted(this.#doc, item.text, APPROVAL_CLASS.banText),
      createElement(this.#doc, 'div', {
        className: APPROVAL_CLASS.banMatches,
        text: APPROVAL_TEXT.matches(item.matches, card.view.title),
      }),
      choiceRow,
    );
    return row;
  }

  #submitAnswer(card: ApprovalCard, decision: CardDecision, answer: CardAnswer = {}): void {
    void this.#send(card, decision, answer);
  }

  async #send(card: ApprovalCard, decision: CardDecision, answer: CardAnswer): Promise<void> {
    const undo = card.startAnswer(sendingState(card.kind, decision));
    this.#notifyPending();

    try {
      await this.#orchestrator()?.decide(card.view.id, decision, answer);
    } catch (error) {
      undo((error as Error).message);
      this.#notifyPending();
    }
  }

  #offerUndo(id: string, foldImmediately: boolean): void {
    const card = this.#cards.get(id);
    if (!card || card.isUndoable || card.outcome !== 'applied') return;

    card.moveActionsToTop();
    this.#addUndo(card);
    card.group.refreshSummary(foldImmediately);
  }

  #addUndo(card: ApprovalCard): void {
    const undo = this.#answerButton(APPROVAL_CLASS.undo, APPROVAL_TEXT.action.undo, () => {
      undo.disabled = true;
      void this.#undo(card).finally(() => {
        undo.disabled = false;
      });
    });
    card.addUndo(undo);
  }

  /** Newest first, as a later change can build on an earlier one. The first that can't be taken back ends it. */
  async #undoAll(group: ApprovalGroup): Promise<void> {
    const cards = [...this.#cards.values()].filter((card) => card.group === group && card.isUndoable);

    for (const card of cards.reverse()) {
      await this.#undo(card);
      if (card.isUndoable) return;
    }
  }

  async #undo(card: ApprovalCard): Promise<void> {
    const { id } = card.view;

    try {
      await this.#orchestrator()?.undoChange(id);
      // The Orchestrator reports it on the chat's events too, but a finished chat may not be listening.
      this.#onResolved({ id, outcome: 'aborted', detail: UNDONE_DETAIL });
    } catch (error) {
      card.showProblem((error as Error).message);
    }
  }

  #onApplying(id: string): void {
    const card = this.#cards.get(id);
    if (!card) return;

    card.showApplying();
    this.#notifyPending();
  }

  #onResolved(result: ApprovalResolution, foldImmediately = false): void {
    const card = this.#cards.get(result.id);
    if (!card) return;

    const dismiss = this.#dismissFinished
      ? createButton(this.#doc, {
          className: APPROVAL_CLASS.dismiss,
          title: APPROVAL_TEXT.dismissTitle,
          icon: icon(this.#doc, 'close', CARD_ICON_SIZE),
          stopsPropagation: true,
          onClick: () => this.removeFinished(card.view.id),
        })
      : null;
    card.showOutcome(result, dismiss, foldImmediately);
    if (canUndo(card.view, result.outcome)) this.#addUndo(card);

    card.group.refreshSummary(foldImmediately);
    this.#notifyPending();
  }
}
