import { UNREAD_TITLE } from '../../../../core/src/approvals/content-review-constants.ts';
import type { ApprovalOutcome } from '../../../../core/src/contracts/approval.ts';
import { plural } from '../../../../core/src/shared/text-format.ts';

/** How long a finished card or group stays open before it folds to one line. */
export const COLLAPSE_MS = 1000;
export const COUNTDOWN_TICK_MS = 1000;
export const CARD_ICON_SIZE = 14;
/** An outline level is two spaces of source indent, drawn as this many pixels. */
export const OUTLINE_INDENT = { spaces: 2, pixels: 14 } as const;

export const APPROVAL_CLASS = {
  group: 'lsai-changes',
  groupOpen: 'lsai-open',
  /** Every card has a row. It stays while the group closes, so that all rows leave together. */
  groupShowsAll: 'lsai-changes-all',
  groupTop: 'lsai-changes-top',
  groupHead: 'lsai-changes-head',
  undoAll: 'lsai-undo lsai-undo-all',
  groupBody: 'lsai-changes-body',
  collapsed: 'lsai-collapsed',
  pageChild: 'lsai-page-child',
  pageTitle: 'lsai-page-title',
  older: 'lsai-older',
  card: 'lsai-card',
  cardAuto: 'lsai-card-auto',
  done: 'lsai-done',
  top: 'lsai-card-top',
  head: 'lsai-card-head',
  title: 'lsai-card-title',
  verb: 'lsai-step-verb',
  state: 'lsai-card-state',
  body: 'lsai-card-body',
  more: 'lsai-card-more',
  target: 'lsai-card-target',
  diffs: 'lsai-diffs',
  diffPair: 'lsai-diffpair',
  pre: 'lsai-card-pre',
  before: 'lsai-before',
  after: 'lsai-after',
  outline: 'lsai-outline',
  outlineRemove: 'lsai-remove',
  outlineRow: 'lsai-outline-row',
  warnings: 'lsai-warnings',
  status: 'lsai-card-status',
  actions: 'lsai-card-actions',
  undo: 'lsai-undo',
  reject: 'lsai-reject',
  apply: 'lsai-apply',
  applyAll: 'lsai-apply-all',
  dismiss: 'lsai-icon lsai-card-dismiss',
  banList: 'lsai-ban-list',
  banItem: 'lsai-ban-item',
  banText: 'lsai-ban-text',
  banMatches: 'lsai-ban-matches',
  banChoice: 'lsai-ban-choice',
  banAccepted: 'lsai-ban-accepted',
  banDenied: 'lsai-ban-denied',
  banDeny: 'lsai-reject lsai-ban-deny',
  banAccept: 'lsai-apply-all lsai-ban-accept',
  banAbort: 'lsai-reject lsai-ban-abort',
  banSend: 'lsai-primary lsai-ban-send',
} as const;

/** A finished card carries its outcome as a class, e.g. `lsai-card-applied`. */
export const outcomeClass = (outcome: ApprovalOutcome): string => `lsai-card-${outcome}`;

const button = (label: string, title: string) => ({ label, title }) as const;

export const APPROVAL_TEXT = {
  question: { decline: button('No', 'Decline this request'), accept: button('Yes', 'Accept this request') },
  request: { decline: button('Decline', 'Decline this request'), accept: button('Approve', 'Accept this request') },
  applyAllTitle: 'Apply this and future eligible changes in this answer only, including changes without links',
  groupToggleTitle: 'Show or hide these changes',
  cardToggleTitle: 'Show or hide details',
  dismissTitle: 'Dismiss this finished change',
  showQuestion: 'Show the question',
  waiting: 'waiting for you',
  applying: 'applying…',
  waitingForAnswer: 'waiting for the answer…',
  applyingIn: (seconds: number) => `applying in ${seconds}s`,
  progress: (done: number, total: number) => `${done}/${total}`,
  warning: (warning: string) => `⚠ ${warning}`,
  matches: (matches: readonly string[], title: string) => {
    if (title === UNREAD_TITLE) return 'No text to check for banned words';

    return `Matches the banned ${plural(matches.length, 'word')} “${matches.join('”, “')}”`;
  },
  sendFailed: (message: string) => `Could not send your answer: ${message}`,
  failed: (detail: string) => `Failed: ${detail}`,
  done: (detail: string) => `Done: ${detail}`,
  undone: 'undone',
  remembered: (memory: string) => `Remembered: ${memory}`,
  memoryUpdated: (memory: string) => `Updated memory: ${memory}`,
  abortedWith: (state: string, detail: string) => `${state} (${detail})`,
  group: {
    createPages: (count: number) => `Create pages (${count})`,
    changes: (count: number) => `${count} changes`,
    applied: (count: number) => ` · ${count} applied`,
    notApplied: (count: number) => ` · ${count} not applied`,
    inProgress: (count: number) => ` · ${count} in progress`,
  },
  action: {
    continueRounds: button('Continue', 'Allow another group of paid API rounds'),
    retry: button('Retry', 'Repeat this request once'),
    stop: button('Stop', 'End this reply here'),
    skip: button('Skip', 'Do not retry this read'),
    abort: button('Abort', 'Stop this change'),
    undo: button('Undo', 'Take this back out of your graph'),
    undoAll: button('Undo all', 'Take back every change of this answer that can still be taken back'),
    no: button('No', 'Keep this on your computer'),
    yes: button('Yes', 'Send the question to the cloud model'),
    keepHere: button("Don't send", 'Nothing goes to this server'),
    sendOut: button('Send', 'Send this text to the server and use its tool'),
    sendOutForChat: button(
      'Allow for this chat',
      'Send this, and let this chat use any tool of this server without asking. A call with a banned word still asks',
    ),
    reject: button('Reject', 'Do not make this change'),
    applyAll: 'Apply all',
    allowLinks: button(
      'Always allow links in this chat',
      'Apply this and future link-only block additions in this chat on this graph. Other warnings still ask.',
    ),
    apply: 'Apply',
    allow: 'Allow',
    allowForChat: button(
      'Allow for this chat',
      'Make this change, and do not show this warning again in this chat. Changes still follow your approval settings',
    ),
    denyChange: button('Deny', 'Do not make this change'),
    delete: 'Delete',
    applyTitle: (shortcut: string) => `Make this change in your graph (${shortcut})`,
    deny: button('Deny', 'Keep this block from the model'),
    accept: button('Accept', 'Send this block to the model'),
    abortQuestion: button('Abort question', 'Stop this question; nothing more is sent to the model'),
    denyAll: button('Deny all', 'Keep every block on this card from the model'),
    acceptAll: button('Accept all', 'Send every block on this card to the model'),
    send: button('Send', 'Send the blocks you accepted; the denied ones are left out'),
  },
} as const;
