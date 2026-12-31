import { ORCHESTRATOR_EVENT, isApprovalEvent } from '../../../core/src/contracts/orchestrator-events.ts';
import { APPS_CHAT_ID, INBOX_CHAT_ID } from '../../../core/src/contracts/fixed-chats.ts';
import type { OrchestratorEvent, OrchestratorEventOf } from '../contracts/plugin-contracts';
import { answerPanelRequest } from '../chat/panel-requests/index.ts';
import type { PanelRequestDeps } from '../chat/panel-requests/index.ts';
import { chatNotSavedMessage } from './chat-not-saved.ts';
import type { OrchestratorClient } from '../transport/orchestrator-client/index';

export { APPS_CHAT_ID, INBOX_CHAT_ID };

/** Approval events kept for a panel opened later. */
const MAX_APP_EVENTS = 300;
/** A card or draft younger than this opens the panel; a replayed older one doesn't. */
const FRESH_CARD_MS = 30_000;

type ChannelOrchestrator = Pick<OrchestratorClient, 'subscribe' | 'completeNoteSearch' | 'completeEditorAction'>;

export type OrchestratorChannelPanel = {
  appEvent(event: OrchestratorEvent): void;
  inboxChanged(): Promise<void>;
  jobsChanged(): Promise<void>;
};

export type OrchestratorChannelsDeps = {
  orchestrator: () => ChannelOrchestrator | null;
  panel: () => OrchestratorChannelPanel | null;
  /** Opens the panel (it may not exist yet). */
  open: () => void;
  requests: Omit<PanelRequestDeps, 'orchestrator'>;
  suggestions?: () => void;
  /** Shows a warning in Logseq. */
  warn?: (
    message: string,
    chats?: OrchestratorEventOf<typeof ORCHESTRATOR_EVENT.chatNotSaved>['data']['chats'],
  ) => void;
  /** A job was made, changed, or ran. */
  jobs?: () => void;
  /** The Orchestrator answered, for the first time or again. */
  connected?: () => void;
  now?: () => number;
};

/**
 * Follows the Orchestrator's Connected apps and Inbox chats while Logseq runs, panel open or not.
 * Following Connected apps is what tells the Orchestrator a card from Claude Desktop or Codex can be
 * seen (otherwise their writes are refused at once), and it is how those apps search the note
 * index and rename pages through this window. The Inbox stream keeps the @ai list current.
 */
export class OrchestratorChannels {
  readonly #dependencies: OrchestratorChannelsDeps;
  readonly #appEvents: OrchestratorEvent[] = [];
  #stops: (() => void)[] = [];

  constructor(dependencies: OrchestratorChannelsDeps) {
    this.#dependencies = dependencies;
  }

  /** (Re)connects both channels, for a new Orchestrator URL or token. */
  start(): void {
    this.stop();
    const orchestrator = this.#dependencies.orchestrator();
    if (!orchestrator) return;

    this.#stops = [
      orchestrator.subscribe(APPS_CHAT_ID, 0, {
        onEvent: (event) => this.#onApp(orchestrator, event),
        onState: () => undefined,
      }),
      orchestrator.subscribe(INBOX_CHAT_ID, 0, {
        onEvent: (event) => this.#onInbox(event),
        onState: (state) => {
          if (state.state !== 'live') return;

          this.#dependencies.connected?.();
          this.#dependencies.suggestions?.();
        },
      }),
    ];
  }

  stop(): void {
    for (const stop of this.#stops) stop();
    this.#stops = [];
    this.#appEvents.length = 0;
  }

  /** A panel created after cards arrived gets them too. */
  replayTo(panel: OrchestratorChannelPanel): void {
    for (const event of this.#appEvents) panel.appEvent(event);
  }

  #isFresh(event: OrchestratorEvent): boolean {
    return (this.#dependencies.now?.() ?? Date.now()) - event.ts < FRESH_CARD_MS;
  }

  #onApp(orchestrator: ChannelOrchestrator, event: OrchestratorEvent): void {
    if (answerPanelRequest(event, { ...this.#dependencies.requests, orchestrator })) return;
    if (!isApprovalEvent(event)) return;

    this.#appEvents.push(event);
    if (this.#appEvents.length > MAX_APP_EVENTS) this.#appEvents.shift();

    this.#dependencies.panel()?.appEvent(event);

    // The backlog replays old cards on every start, and those shouldn't pop the panel open.
    if (event.type === ORCHESTRATOR_EVENT.approvalRequest && event.data.auto !== true && this.#isFresh(event)) {
      this.#dependencies.open();
    }
  }

  #onInbox(event: OrchestratorEvent): void {
    if (event.type === ORCHESTRATOR_EVENT.memorySuggestions) this.#dependencies.suggestions?.();
    if (event.type === ORCHESTRATOR_EVENT.chatNotSaved) this.#warnNotSaved(event);
    if (event.type === ORCHESTRATOR_EVENT.jobsChanged) this.#jobsChanged();
    if (event.type !== ORCHESTRATOR_EVENT.inboxChanged) return;

    void this.#dependencies.panel()?.inboxChanged();

    if ((event.data.state === 'draft' || event.data.state === 'waiting') && this.#isFresh(event)) {
      this.#dependencies.open();
    }
  }

  /** The backlog replays old warnings on every start; those were shown already. */
  #warnNotSaved(event: OrchestratorEventOf<typeof ORCHESTRATOR_EVENT.chatNotSaved>): void {
    if (this.#isFresh(event)) this.#dependencies.warn?.(chatNotSavedMessage(event.data), event.data.chats);
  }

  #jobsChanged(): void {
    this.#dependencies.jobs?.();
    void this.#dependencies.panel()?.jobsChanged();
  }
}
