import { BRIDGE_EVENT } from '../../../../core/src/contracts/bridge-events.ts';
import { randomUUID } from 'node:crypto';
import type { EventLog } from '../chat-event-log/index.ts';
import { requestLabel } from '../turn-request-formatting/index.ts';
import { log } from '../../observability/bridge-logger/index.ts';
import type { CompactResult, Provider } from '../../providers/provider-types.ts';
import { removeRunArtifactsForTurns } from '../../runtime/turn-artifacts.ts';
import { PdfTexts } from '../../pdf/pdf-texts.ts';

import { RunningTraces } from './running-traces.ts';
import { ResourceWarnings } from './resource-warnings.ts';
import { previewTurn } from './preview.ts';
import { PromptReceipts } from '../../../../core/src/prompts/prompt-receipts.ts';
import type { ChatMeta, ChatStore, QueuedTurn } from '../chat-store/index.ts';
import type { ActiveTurn, PreparedTurn, RunningTurn, StartedTurn, StartTurnInput, TurnRunnerOptions } from './types.ts';

import { omitUndefined } from '../../../../core/src/shared/objects.ts';
import { HTTP_STATUS } from '../../../../core/src/contracts/http-status.ts';

import { ApiWatchdogs } from './api-watchdogs.ts';
import type { TimeoutWarning } from './api-watchdogs.ts';
import { compactChat, requireCompaction } from './chat-compaction.ts';
import { leaveProject } from './chat-project.ts';
import { chatShareState, recordShare } from './chat-sharing.ts';
import type { ShareState } from './chat-sharing.ts';
import { readLimitsFor, searchLimitsOf } from './read-limits.ts';
import type { ReadLimits } from './read-limits.ts';
import { loadTurnContext } from './turn-context.ts';
import type { TurnContext } from './turn-context.ts';
import { TurnError } from './turn-error.ts';
import { executeTurn } from './turn-execution.ts';
import { announceTurn, storeRequest } from './turn-records.ts';
import { prepareTurn } from './turn-preparation.ts';
import { ChatEventLogs } from './chat-event-logs.ts';
import { ChatLocks } from '../chat-locks.ts';
import { checkRequestGraph, QueuedCompletions, queuedTurnFrom, turnInputFrom } from './turn-queue.ts';

export type { StartedTurn, StartTurnInput } from './types.ts';
export { TurnError } from './turn-error.ts';

/**
 * Runs one turn at a time per chat: stores the user message, calls the provider,
 * streams its output into the chat's event log and stores the assistant reply.
 */
export class TurnRunner {
  readonly epoch: string;
  readonly prompts = new PromptReceipts();
  async preview(chat: ChatMeta | null, input: StartTurnInput) {
    const chatId = chat?.id ?? randomUUID();

    if (this.isBusy(chatId) || chat?.queue?.length) {
      throw new TurnError(HTTP_STATUS.conflict, 'Wait for the current turn before previewing.');
    }

    const provider = this.#requireProvider(input.providerId);
    if (!provider.preview) throw new TurnError(HTTP_STATUS.badRequest, 'Preview unavailable for this provider.');

    const prepared = await prepareTurn(provider, input, await this.#options.limits?.());
    return previewTurn(
      { ...this.#options, chat, chatId, input, prepared, pdfTexts: this.#pdfTexts },
      provider.preview.bind(provider),
    );
  }

  readonly #options: TurnRunnerOptions;
  readonly #store: ChatStore;
  readonly #providers: Map<string, Provider>;
  readonly #logs: ChatEventLogs;
  #active = new Map<string, ActiveTurn>();

  readonly #locks = new ChatLocks();
  readonly #queuedCompletions = new QueuedCompletions();
  readonly #watchdogs: ApiWatchdogs;
  readonly #resources = new ResourceWarnings();

  #deleting = new Set<string>();

  #onSettled: ((chatId: string) => void) | undefined;
  readonly #chatMemory: TurnRunnerOptions['chatMemory'];
  readonly #pdfTexts = new PdfTexts();
  readonly #traces: RunningTraces;

  constructor(options: TurnRunnerOptions) {
    this.#options = options;
    this.#store = options.store;
    this.#traces = new RunningTraces(options.traces);
    this.#providers = new Map(options.providers.map((provider) => [provider.id, provider]));
    this.epoch = options.epoch;
    this.#logs = new ChatEventLogs({
      epoch: options.epoch,
      store: options.store,
      recorderOf: (turnId) => this.#traces.recorderOf(turnId),
    });
    this.#onSettled = options.onSettled;
    this.#watchdogs = new ApiWatchdogs({
      timeoutMs: options.apiTimeoutMs,
      isActive: (chatId, active) => this.#active.get(chatId) === active,
    });
    this.#chatMemory = options.chatMemory;
  }

  /** Called when a turn is cancelled or ends (e.g. to reject approvals still waiting). */
  set onSettled(handler: ((chatId: string) => void) | undefined) {
    this.#onSettled = handler;
  }

  providers(): Provider[] {
    return [...this.#providers.values()];
  }

  eventLog(chatId: string): EventLog {
    return this.#logs.get(chatId);
  }

  isBusy(chatId: string): boolean {
    return this.#active.has(chatId);
  }

  #requireProvider(id: string): Provider {
    const provider = this.#providers.get(id);
    if (!provider) throw new TurnError(HTTP_STATUS.badRequest, `unknown provider "${id}"`);

    return provider;
  }

  async shareState(chatId: string, providerId: string): Promise<ShareState> {
    return chatShareState(this.#store, chatId, this.#requireProvider(providerId));
  }

  /** Your answer. Yes covers everything said so far; what comes later needs its own answer. */
  async share(chatId: string, providerId: string, shareApproved: boolean): Promise<void> {
    const provider = this.#requireProvider(providerId);
    if (this.#active.has(chatId)) throw new TurnError(HTTP_STATUS.conflict, 'a turn is running in this chat');

    const chat = await this.#store.get(chatId);
    if (!chat) throw new TurnError(HTTP_STATUS.notFound, 'chat not found');

    const messageCount = await recordShare(this.#store, chat, { providerId: provider.id, shareApproved });
    await this.#options.audit.record({
      kind: 'consent',
      chatId,
      provider: provider.id,
      outcome: shareApproved ? `shared ${messageCount} messages` : 'not shared',
    });
    if (shareApproved) await provider.renewSession?.(chatId);
    // A "no" also takes the chat off the memory page, which every cloud model can read.
    else this.#chatMemory?.schedule();
  }

  async start(chatId: string, input: StartTurnInput): Promise<StartedTurn> {
    const graph = this.#options.currentGraph?.();
    return this.#locks.run(chatId, () => this.#startOrQueue(chatId, input, graph));
  }

  async #startOrQueue(chatId: string, input: StartTurnInput, graph: string | null | undefined): Promise<StartedTurn> {
    const chat = await this.#store.get(chatId);
    if (!chat) throw new TurnError(HTTP_STATUS.notFound, 'chat not found');

    const prepared = await prepareTurn(this.#requireProvider(input.providerId), input, await this.#options.limits?.());
    checkRequestGraph(this.#options.currentGraph?.(), graph);
    const queue = chat.queue ?? [];
    // A persisted item still goes first in the tiny gap after a turn settles and before the
    // drain starts it. This also covers a bridge that has just resumed a durable queue.
    if (this.#active.has(chatId) || queue.length > 0) return this.#enqueue(chat, input, prepared);

    return this.#startNow(chatId, input, { prepared, turnId: randomUUID() });
  }

  async steer(chatId: string, turnId: string, text: string): Promise<boolean> {
    const active = this.#active.get(chatId);
    const codex = this.#providers.get('codex');
    if (!active || active.turnId !== turnId || active.controller.signal.aborted || !codex?.steer) return false;
    if (!(await codex.steer(chatId, turnId, text))) return false;

    await this.#store.append(chatId, {
      role: 'user',
      parts: [{ type: 'text', text }],
      meta: { turnId, provider: codex.id, locality: codex.locality, contextUuids: [] },
    });
    return true;
  }

  async #enqueue(chat: ChatMeta, input: StartTurnInput, prepared: PreparedTurn): Promise<StartedTurn> {
    const queue = chat.queue ?? [];

    if (prepared.limits.queueSize && queue.length >= prepared.limits.queueSize) {
      throw new TurnError(
        HTTP_STATUS.conflict,
        `Queue limit reached (${prepared.limits.queueSize}). Increase it under Limits and timeouts.`,
      );
    }

    const queuedTurn = { ...queuedTurnFrom(input), graph: this.#options.currentGraph?.() };
    const position = queue.length + 1;
    await this.#store.update(chat.id, { queue: [...queue, queuedTurn] });
    const done = this.#queuedCompletions.waitFor(queuedTurn.id);
    this.eventLog(chat.id).append(
      BRIDGE_EVENT.turnQueued,
      {
        id: queuedTurn.id,
        position,
        text: requestLabel(queuedTurn),
        queuedAt: queuedTurn.queuedAt,
        provider: prepared.provider.id,
        model: prepared.modelId,
      },
      queuedTurn.id,
    );
    if (!this.#active.has(chat.id)) void this.#drainQueue(chat.id);

    return { turnId: queuedTurn.id, done, queued: true, queuePosition: position };
  }

  async #startNow(
    chatId: string,
    input: StartTurnInput,
    { prepared, turnId }: { prepared: PreparedTurn; turnId: string },
  ): Promise<StartedTurn> {
    if (this.#active.has(chatId)) throw new TurnError(HTTP_STATUS.conflict, 'a turn is already running in this chat');

    const turn = this.#openTurn({ ...prepared, chatId, turnId, effort: input.effort, mode: input.mode });
    const { projects } = this.#options;
    Object.assign(turn.active.readLimits ?? {}, searchLimitsOf(input, prepared.provider.locality, projects));

    let context: TurnContext;

    try {
      context = await loadTurnContext(this.#options, turn, input);
      turn.graph = await this.#chatMemory?.openGraph();
      await leaveProject(this.#options, chatId, input.project);
      await storeRequest(this.#store, turn, { input, context });
    } catch (error) {
      this.#active.delete(chatId);
      await this.#traces.finish(turn, 'error');
      throw error;
    }

    await this.#chatMemory?.turnStarted(turn).catch(() => log.warn('Could not record a chat for memory'));
    await announceTurn(this.#options.audit, turn, context);
    if (turn.provider.api === true) void this.#watchdogs.arm(turn);

    const stopMonitoring = this.#resources.watch(this.#store.dir, turn);
    const done = this.#runTurn(turn, context).finally(stopMonitoring);
    turn.active.done = done;
    return { turnId, done, queued: false, queuePosition: 0 };
  }

  /** Takes the chat's one active slot and starts its trace. */
  #openTurn(request: Omit<RunningTurn, 'active' | 'events' | 'trace'>): RunningTurn {
    const { chatId, turnId } = request;
    const active: ActiveTurn = {
      readLimits: readLimitsFor(request),
      turnId,
      controller: new AbortController(),
      startedAt: Date.now(),
    };
    const trace = this.#traces.start(request, active.startedAt);
    active.controller.signal.addEventListener('abort', () => this.#onSettled?.(chatId), { once: true });
    this.#active.set(chatId, active);
    return { ...request, active, trace, events: this.eventLog(chatId) };
  }

  readLimits(chatId: string, turnId: string): ReadLimits | undefined {
    const turn = this.#active.get(chatId);
    return turn?.turnId === turnId ? turn.readLimits : undefined;
  }

  /** Current warning state for a reconnecting panel. The event log alone cannot cover a late join. */
  timeoutWarning(chatId: string): TimeoutWarning | undefined {
    const active = this.#active.get(chatId);
    return active && this.#watchdogs.warning(active);
  }

  /** Starts the next stored request, if any. Exactly one request runs in each chat. */
  async #drainQueue(chatId: string): Promise<void> {
    await this.#locks.run(chatId, async () => {
      while (!this.#active.has(chatId) && !this.#deleting.has(chatId)) {
        const chat = await this.#store.get(chatId);
        const queuedTurn = chat?.queue?.[0];
        if (!chat || !queuedTurn) return;

        await this.#store.update(chatId, { queue: (chat.queue ?? []).slice(1) });
        await this.#startQueued(chatId, queuedTurn);
      }
    });
  }

  async #startQueued(chatId: string, queuedTurn: QueuedTurn): Promise<void> {
    const { id } = queuedTurn;
    const events = this.eventLog(chatId);
    events.append(BRIDGE_EVENT.turnDequeued, { id }, id);

    try {
      const input = turnInputFrom(queuedTurn);
      const prepared = await prepareTurn(
        this.#requireProvider(input.providerId),
        input,
        await this.#options.limits?.(),
      );
      checkRequestGraph(this.#options.currentGraph?.(), queuedTurn.graph);
      await this.#startNow(chatId, input, { prepared, turnId: id });
    } catch (error) {
      // A saved request can become invalid after an upgrade or model removal. Drop only that
      // one and continue with the rest, rather than letting the whole queue get stuck.
      events.append(BRIDGE_EVENT.turnQueueFailed, { id, message: (error as Error).message }, id);
      this.#queuedCompletions.finish(id);
    }
  }

  /** Resume durable queues after the bridge has started listening. */
  async resumeQueues(): Promise<void> {
    const chats = await this.#store.list();
    await Promise.all(chats.filter((chat) => (chat.queue?.length ?? 0) > 0).map((chat) => this.#drainQueue(chat.id)));
  }

  /**
   * Compresses a chat's context in the provider's own session (only Claude keeps one). It takes
   * the chat's one active slot like a reply does: a message sent meanwhile queues behind it, and
   * Stop cancels it. The chat gets a notice with the sizes before and after.
   */
  async compact(chatId: string, providerId: string, model: string): Promise<CompactResult> {
    const provider = requireCompaction(this.#requireProvider(providerId));

    if (!(await provider.models()).some((candidate) => candidate.id === model)) {
      throw new TurnError(HTTP_STATUS.badRequest, `unknown model "${model}" for provider "${provider.id}"`);
    }

    const { controller } = await this.#locks.run(chatId, () => this.#reserveIdleChat(chatId));

    try {
      return await compactChat(
        { chatId, provider, model, signal: controller.signal },
        { events: this.eventLog(chatId), audit: this.#options.audit },
      );
    } finally {
      this.#active.delete(chatId);
      this.#onSettled?.(chatId);
      void this.#drainQueue(chatId);
    }
  }

  async #reserveIdleChat(chatId: string): Promise<ActiveTurn> {
    const chat = await this.#store.get(chatId);
    if (!chat) throw new TurnError(HTTP_STATUS.notFound, 'chat not found');

    if (this.#active.has(chatId) || (chat.queue?.length ?? 0) > 0) {
      throw new TurnError(HTTP_STATUS.conflict, 'a reply is still running in this chat');
    }

    const active: ActiveTurn = { turnId: randomUUID(), controller: new AbortController(), startedAt: Date.now() };
    this.#active.set(chatId, active);
    return active;
  }

  cancel(chatId: string): boolean {
    const active = this.#active.get(chatId);
    if (!active) return false;

    active.controller.abort();
    return true;
  }

  /**
   * Turns off the API safety deadline for one currently-running reply. A turn id prevents an old
   * warning card from affecting a newer reply in the same chat.
   */
  continueWithoutTimeout(chatId: string, turnId: string): boolean {
    const active = this.#active.get(chatId);
    if (!active || active.turnId !== turnId) return false;

    const result = this.#watchdogs.continue(active);
    if (result === 'continued') this.eventLog(chatId).append(BRIDGE_EVENT.turnTimeoutContinued, {}, turnId);

    return result !== null;
  }

  cancelAll(): void {
    for (const chatId of this.#active.keys()) this.cancel(chatId);
  }

  running(): string[] {
    return [...this.#active.keys()];
  }

  /** Stops any reply first and waits for it, because a stopping reply still stores what it had. */
  async deleteChat(chatId: string, keepArchive = false): Promise<void> {
    await this.#locks.run(chatId, async () => {
      this.#deleting.add(chatId);

      try {
        const chat = await this.#store.get(chatId);
        if (chat) await this.#deleteStoredChat(chat, keepArchive);
      } finally {
        this.#deleting.delete(chatId);
      }
    });
  }

  async #deleteStoredChat(chat: ChatMeta, keepArchive: boolean): Promise<void> {
    const turnIds = await this.#stopAllTurns(chat);
    const remainingChats = (await this.#store.list()).filter((candidateChat) => candidateChat.id !== chat.id);
    // Providers first: if that fails, the chat stays, so you can try again.
    for (const provider of this.#providers.values()) await provider.forget?.(remainingChats);
    if (this.#options.runDir) await removeRunArtifactsForTurns(this.#options.runDir, turnIds);

    await this.#traces.forget(chat.id);
    await this.#chatMemory?.retainArchive(chat.id, keepArchive);

    try {
      await this.#store.remove(chat.id);
    } catch (error) {
      if (keepArchive) await this.#chatMemory?.retainArchive(chat.id, false);

      throw error;
    }

    await this.#options.onDeleted?.(chat.id);
    this.#chatMemory?.schedule();
    this.prompts.forget(chat.id);
    this.#logs.forget(chat.id);
  }

  /** Empties the queue, waits for a running reply to stop, and returns every turn id this chat had. */
  async #stopAllTurns(chat: ChatMeta): Promise<string[]> {
    const turnIds = new Set((chat.queue ?? []).map((item) => item.id));
    for (const queuedId of turnIds) this.#queuedCompletions.finish(queuedId);
    await this.#store.update(chat.id, { queue: [] });
    const active = this.#active.get(chat.id);

    if (active) {
      turnIds.add(active.turnId);
      active.controller.abort();
      await active.done;
    }

    const messages = await this.#store.messages(chat.id);
    return [...turnIds, ...messages.flatMap(({ meta }) => meta?.turnId ?? [])];
  }

  async #runTurn(turn: RunningTurn, context: TurnContext): Promise<void> {
    const { chatId, turnId, provider, active, events } = turn;
    const { approvals, store, audit, reviewMemory, review } = this.#options;
    const dependencies = {
      ...{ approvals, store, audit, reviewMemory, review },
      ...{ prompts: this.prompts, watchdogs: this.#watchdogs, pdfTexts: this.#pdfTexts },
    };
    const { stopReason, usage, fast, messageId } = await executeTurn(dependencies, turn, context);
    if (stopReason !== 'end') this.#options.projects?.forget(chatId, provider.id);

    this.#watchdogs.clear(active);
    this.#active.delete(chatId);
    this.#onSettled?.(chatId);
    void this.#chatMemory?.afterTurn(chatId).catch(() => log.warn('Could not check ended chats'));
    // The panel gets only this content-free snapshot, never a prompt, note fragment or reply.
    await this.#traces.finish(turn, stopReason, (trace) => events.append(BRIDGE_EVENT.turnTrace, { trace }, turnId));
    const elapsedMs = Math.max(0, Date.now() - active.startedAt);
    events.append(
      BRIDGE_EVENT.turnEnd,
      { stopReason, elapsedMs, ...omitUndefined({ usage, messageId }), ...(fast ? { fast: true } : {}) },
      turnId,
    );
    await this.#options.audit.record({
      kind: 'turn.end',
      chatId,
      turnId,
      provider: provider.id,
      model: turn.modelId,
      outcome: stopReason,
    });
    this.#queuedCompletions.finish(turnId);
    void this.#drainQueue(chatId);
  }
}
