import { GOAL_PASSES } from '../../../../core/src/contracts/chat-commands.ts';
import { GOALS_PAGE } from '../../../../core/src/contracts/goals.ts';
import { CHAT_OPTIONS_TEXT } from '../chat-options-dialog-constants.ts';
import type { RagSource } from '../../contracts/plugin-contracts';

export const CHAT_VIEW_CLASS = {
  promptDialog: 'lsai-prompt-dialog',
  promptSummary: 'lsai-prompt-summary',
  promptView: 'lsai-prompt-view',
  promptAmount: 'lsai-prompt-amount',
  popup: 'lsai-limit-popup',
  limitActions: 'lsai-limit-actions',
  dismissLimit: 'lsai-limit-dismiss',
  view: 'lsai-view',
  workspace: 'lsai-workspace',
  log: 'lsai-log',
  jump: 'lsai-jump',
  notice: 'lsai-notice',
  error: 'lsai-error',
  footer: 'lsai-foot',
  draft: 'lsai-draft',
  draftText: 'lsai-draft-text',
  rejectDraft: 'lsai-reject',
  applyDraft: 'lsai-apply',
  banner: 'lsai-banner',
  bannerText: 'lsai-banner-text',
  bannerClose: 'lsai-icon lsai-banner-close',
  linkButton: 'lsai-linkbtn',
  collapsed: 'lsai-collapsed',
  detailedActivity: 'lsai-activity-detailed',
} as const;

export const COMPOSER_CLASS = {
  root: 'lsai-composer',
  /** What goes with the message: its project, the pinned blocks and the skills. */
  chips: 'lsai-chip-rows',
  input: 'lsai-input',
  actions: 'lsai-actions',
  moreButton: 'lsai-round lsai-plus',
  gap: 'lsai-gap',
  send: 'lsai-send',
  stop: 'lsai-stop',
  cancelling: 'lsai-cancelling',
  choices: 'lsai-under',
} as const;

export const EMPTY_CHAT_CLASS = {
  root: 'lsai-empty',
  title: 'lsai-empty-title',
  copy: 'lsai-empty-copy',
  suggestions: 'lsai-empty-actions',
  suggestion: 'lsai-empty-action',
  switchSuggestion: 'lsai-empty-switch',
  verb: 'lsai-empty-verb',
} as const;

export const MESSAGE_CLASS = {
  userTurn: 'lsai-turn lsai-user-turn',
  turnHead: 'lsai-turn-head',
  turnRole: 'lsai-turn-role',
  time: 'lsai-time',
  userMessage: 'lsai-msg lsai-user',
  userText: 'lsai-user-text',
  long: 'lsai-long',
  open: 'lsai-open',
  /** Plays the entry animation once. */
  fresh: 'lsai-new',
  answer: 'lsai-msg lsai-assistant lsai-answer',
  body: 'lsai-body',
  /** Text that is not rendered as Markdown yet. */
  plain: 'lsai-plain',
  replyFooter: 'lsai-reply-foot',
  replyDetails: 'lsai-reply-meta',
  /** The small buttons under a reply: Copy and Branch. */
  replyAction: 'lsai-reply-action',
  branch: 'lsai-reply-action lsai-branch',
  sources: 'lsai-rag-sources lsai-collapsed',
  sourcesTitle: 'lsai-rag-sources-title',
  source: 'lsai-rag-source',
  sourcePicture: 'lsai-source-picture',
} as const;

export const RUN_CLASS = {
  root: 'lsai-msg lsai-assistant lsai-run lsai-streaming',
  streaming: 'lsai-streaming',
  card: 'lsai-run',
  open: 'lsai-run-open',
  hasTrace: 'lsai-has-trace',
  header: 'lsai-run-header',
  head: 'lsai-run-head',
  marker: 'lsai-run-marker',
  state: 'lsai-run-state',
  summary: 'lsai-run-summary',
  count: 'lsai-run-count',
  settings: 'lsai-run-settings',
  trace: 'lsai-run-trace',
  preview: 'lsai-run-preview',
  slot: 'lsai-slot',
  status: 'lsai-live',
} as const;

export const RUN_CONTEXT_CLASS = {
  button: 'lsai-run-context',
  label: 'lsai-run-context-label',
  popover: 'lsai-run-context-pop',
  title: 'lsai-run-context-pop-title',
  value: 'lsai-run-context-pop-value',
  detail: 'lsai-run-context-pop-detail',
  meter: 'lsai-run-context-pop-meter',
  fill: 'lsai-run-context-pop-fill',
} as const;

export const STEPS_CLASS = {
  root: 'lsai-steps',
  body: 'lsai-steps-body',
  head: 'lsai-steps-head',
  tokens: 'lsai-step-tokens',
  expanded: 'lsai-steps-expanded',
  detailed: 'lsai-detailed',
  runningStep: 'lsai-step lsai-running',
  running: 'lsai-running',
  succeeded: 'lsai-ok',
  failed: 'lsai-fail',
  /** A step whose change card already shows it. */
  shownAsChange: 'lsai-as-change',
  icon: 'lsai-step-icon',
  verb: 'lsai-step-verb',
  text: 'lsai-step-text',
  toggle: 'lsai-step-toggle',
  /** The steps between two thoughts. */
  group: 'lsai-step-group',
  groupFolded: 'lsai-step-group-folded',
  groupHead: 'lsai-step-group-head',
  groupBody: 'lsai-step-group-body',
  thought: 'lsai-thought',
  thoughtToggle: 'lsai-thought-toggle',
} as const;

export const TIMEOUT_WARNING_CLASS = {
  root: 'lsai-timeout-warning',
  text: 'lsai-timeout-warning-text',
  continueButton: 'lsai-timeout-continue',
} as const;

export const RUN_PHASE_CLASS = {
  working: 'lsai-run-working',
  review: 'lsai-run-review',
  completed: 'lsai-run-completed',
  failed: 'lsai-run-failed',
  stopped: 'lsai-run-stopped',
} as const;

export const RUN_PHASE_LABEL = {
  working: 'Working',
  review: 'Review required',
  completed: 'Completed',
  failed: 'Failed',
  stopped: 'Stopped',
} as const;

export const CHAT_VIEW_TEXT = {
  conversation: 'Conversation',
  jump: 'Jump to latest',
  jumpTitle: 'Scroll to the newest activity',
  nothingToSave: 'Nothing new to save.',
  stopFailed: 'Could not stop the reply. Try Stop again.',
  saveFailed: (message: string) => `Could not save: ${message}`,
  sendFailed: (message: string) => `Could not send: ${message}`,
  queuedTaskFailed: (message: string | undefined) => `Could not start a queued task: ${message ?? 'unknown error'}`,
  handOffWhileBusy: 'Wait for this answer to finish, then pick the other model.',
  handOffFailed: (message: string) => `Could not continue this chat there: ${message}`,
  handOffNoAnswer: 'the other engine did not answer.',
  branchFailed: (message: string) => `Could not branch this chat: ${message}`,
  pinFailed: (message: string) => `This reply was not pinned: ${message}`,
  orchestratorRestarted: 'The orchestrator restarted, so this reply was lost. Send your message again.',
  unknownError: 'error',
  newChat: 'New chat',
  fastWithCredits:
    "Fast mode is on for this chat. It's paid from your usage credits at higher rates, even with plan usage left, and the next message pays that rate for the whole chat so far.",
  fastWithoutCredits: 'Fast mode is on, but you have no usage credits, so replies stay at normal speed.',
  unknownProvider: 'This provider',
  imagesUnsupported: (provider: string) =>
    `${provider} cannot receive image attachments. Choose Codex, Ollama, or a vision-capable API model.`,
} as const;

export const DRAFT_TEXT = {
  notSaved: "This reply isn't in your notes yet.",
  reject: 'Reject',
  rejectTitle: 'Throw this draft away',
  apply: 'Apply',
  applyTitle: 'Save this as a reply to your note',
} as const;

export const BANNER_TEXT = {
  viewUsage: 'View usage',
  viewUsageTitle: 'Open your usage on claude.ai',
  close: 'Hide this until it changes',
} as const;

export const COMPOSER_TEXT = {
  planMode: {
    label: 'Plan mode  /plan',
    title: 'Read notes and propose a plan. Stops before making changes. Web and the search agent are off.',
  },
  goalMode: {
    label: 'Goal  /goal',
    title: `Work until finished or blocked. Codex allows up to ${GOAL_PASSES} runs. Change Claude Code goal mode in Settings. Extra runs use tokens.`,
  },
  placeholder: {
    browserLocal: { idle: 'Message local Plugin engine…', busy: 'Local model is responding…' },
    orchestrator: { idle: 'Message Logseq AI…', busy: 'Add a task to the queue…' },
  },
  inputTitle: {
    browserLocal: 'Drop or paste an image and type a message. Requires a vision-capable model.',
    orchestrator: 'Drop PDFs, .txt/.md files or images here. Paste a copied image with Ctrl+V or ⌘V.',
  },
  more: 'Chat actions',
  preview: 'Preview context',
  send: 'Send message',
  stop: 'Stop the reply',
  cancelling: 'Cancelling…',
  cancellingLabel: 'Cancelling reply',
  goalsFailed: (message: string) => `Could not open your goals: ${message}`,
  saveChat: 'Save chat to a page',
  saveChatTitle: 'Puts this chat in your notes, one block per message. A card asks first.',
} as const;

export const EMPTY_CHAT_TEXT = {
  switchVerb: (now: string, other: string) => `${now} is chosen. Click for ${other}.`,
  title: 'What are you working on?',
  pageTitle: (title: string) => `Work with ${title}`,
  copy: 'Ask about your notes, turn an idea into tasks, or find connections across pages.',
  pageCopy:
    'Your open-page context is ready for the next message. Start with a question or choose a useful first step.',
} as const;

const sourceName = (source: RagSource): string => source.label || 'Logseq block';

export const MESSAGE_TEXT = {
  you: 'You',
  yourRequest: 'Your request',
  agentResponse: 'Agent response',
  copy: 'Copy this reply',
  pin: 'Pin this reply: its sources are watched, and new notes are compared with it',
  branch: 'Branch into a new chat from this reply',
  localModel: (label: string) => `${label} · local`,
  cliModel: (label: string) => `${label} · CLI`,
  sources: 'Notes used for this reply',
  sourcesTitle: 'Show or hide the notes used for this reply',
  sourceCount: (count: number) => `Sources · ${count}`,
  source: sourceName,
  openSource: (source: RagSource) => `Open source: ${sourceName(source)}`,
  citedSource: (number: number, label: string) => `[${number}] ${label}`,
  unknownCitation: 'Logseq block',
  missingCitation: 'This note is gone',
} as const;

const actionCount = (count: number): string => `${count} ${count === 1 ? 'action' : 'actions'}`;

export const RUN_TEXT = {
  /** The answer before its first token. */
  emptyAnswer: '',
  activity: 'Agent activity',
  headTitle: 'Show or hide this task’s activity',
  inspect: 'Inspect turn context',
  usageTitle: 'Input / output, cache read / write',
  stepsTitle: 'Show or hide the steps',
  showMore: 'Show more',
  showLess: 'Show less',
  thinking: 'Thinking',
  thinkingLocally: 'Thinking locally',
  starting: 'Starting',
  startingTask: 'Starting task',
  localModelPreparing: 'Local model is preparing a response',
  stillWorking: 'Still working',
  working: RUN_PHASE_LABEL.working,
  interrupted: 'interrupted',
  reviewChange: 'Review a proposed change',
  responseReady: 'Response ready',
  taskComplete: 'Task complete',
  taskFailed: 'Task ended with an error',
  taskStopped: 'Task stopped',
  writingResponse: 'Writing response',
  usingSources: (count: number) => `Using ${count} note source${count === 1 ? '' : 's'}`,
  withoutNotes: 'Continuing without note retrieval',
  searchingNotes: 'Searching your notes',
  actionCount,
  activityDuration: (elapsed: string) => `Activity · ${elapsed}`,
  failedCount: (count: number) => `${count} failed`,
  hiddenByPrivacy: (count: number) => ` · ${count} hidden by your privacy settings`,
} as const;

export const RUN_CONTEXT_TEXT = {
  buttonTitle: 'Show context use for this turn',
  label: (tokens: string) => `Context ${tokens}`,
  summary: (used: string, window: string, percent: number) =>
    `Context: ${used} of ${window} tokens (${percent}%). Show details.`,
  heading: 'Context',
  value: (used: string, window: string) => `${used} / ${window} tokens`,
  detail: (percent: number) => `${percent}% of this model’s context window`,
  meter: 'Context window used',
  popover: 'Context use',
} as const;

export const TIMEOUT_WARNING_TEXT = {
  warning: (elapsed: string, remaining: string) =>
    `This API reply has been running for ${elapsed}. To prevent accidental loops, it will automatically stop in ${remaining}. You can change the API reply timeout in Settings.`,
  continue: 'Continue without a time limit',
  continueTitle: 'Let this API reply continue until it finishes or you press Stop',
  continuing: 'Continuing…',
  alreadyEnded: 'Reply already ended',
  retry: 'Try again',
  continued: 'This API reply will continue without a time limit. You can still press Stop at any time.',
} as const;

export const CHAT_ICON_SIZE_PX = {
  fast: 12,
  replyAction: 13,
  step: 13,
  contextRing: 13,
  runSettings: 13,
  chevron: 14,
} as const;

export const COMPOSER_SIZE = { fallbackLineHeightPx: 22, maxLines: 6, verticalPaddingPx: 4 } as const;

/** Within this distance of the end, new text keeps the view scrolled down. */
export const SCROLL_END_TOLERANCE_PX = { thinking: 24, log: 96 } as const;

export const LIMIT_POPUP = {
  title: 'Logseq AI',
  dismiss: 'Dismiss',
  mute: 'Mute repeats this session',
  muteHint: 'Hide future copies of this warning in popups and chats until the plugin reloads.',
  panel: '#lsai-panel',
};

/** The rows of the gear menu, by the value each row has. */
export const SETTINGS_ROW_TEXT = {
  instructions: { label: CHAT_OPTIONS_TEXT.instructions },
  goals: {
    label: 'My goals',
    title: `Opens the page “${GOALS_PAGE}”. The AI reads it before every task. Leave it empty to turn this off.`,
  },
  pinned: { label: 'Pinned answers', title: 'Answers whose sources are watched' },
  summaries: { label: 'Journal summaries', title: 'Weeks and months of your journal in a few lines' },
  plugin: { label: 'Plugin settings', title: 'Models, changes, @ai, privacy and the keyboard' },
  rules: { label: 'System prompt', title: "Replaces Claude's and Codex's own, which are written for coding" },
} as const;
