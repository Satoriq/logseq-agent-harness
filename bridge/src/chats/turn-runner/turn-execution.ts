import type { PromptReceipts } from '../../../../core/src/prompts/prompt-receipts.ts';
import type { PromptView } from '../../../../core/src/contracts/prompt-view.ts';
import type { ToolApprovalPort } from '../../../../core/src/tools/tool-runner.ts';
import { limitQuestion } from '../limit-question.ts';
import { graphReadScope } from '../../tools/logseq-cli/retry.ts';
import { BRIDGE_EVENT, providerEventBody } from '../../../../core/src/contracts/bridge-events.ts';
import type { AuditLog } from '../../observability/audit-log/index.ts';
import { log } from '../../observability/bridge-logger/index.ts';
import type { ProviderEvent, TurnRequest, TurnResult } from '../../providers/provider-types.ts';
import type { ContentReview } from '../../approvals/content-review/index.ts';
import type { PdfTexts } from '../../pdf/pdf-texts.ts';
import { transcriptFor } from '../chat-store/index.ts';
import { answerWithKraken } from '../kraken/index.ts';
import { KRAKEN_STEP } from '../kraken/kraken-constants.ts';
import { answerWithPlan } from '../planner/index.ts';
import { PLANNER_STEP } from '../planner/planner-constants.ts';
import type { ChatStore, StoredMessage } from '../chat-store/index.ts';
import type { ApiWatchdogs } from './api-watchdogs.ts';
import { reviewMessages, reviewOptions } from './message-review.ts';
import { MEMORY_REVIEW_COMMAND } from '../../../../core/src/contracts/chat-records.ts';
import type { TurnContext } from './turn-context.ts';
import type { RunningTurn, TurnRunnerOptions } from './types.ts';

/** `at()` index of the message before the one this turn answers. */
const PRECEDING_MESSAGE_INDEX = -2;

/** Work that is no call of a Bridge tool, so nothing else records it. */
const AUDITED_STEPS: ReadonlySet<string> = new Set([
  'web_search',
  'image_generation',
  'subagent',
  KRAKEN_STEP,
  PLANNER_STEP,
]);

export type TurnExecutionDependencies = {
  reviewMemory?: TurnRunnerOptions['reviewMemory'];
  prompts: PromptReceipts;
  approvals?: ToolApprovalPort;
  store: ChatStore;
  audit: AuditLog;
  watchdogs: ApiWatchdogs;
  /** The banned-words check on attachments and @ai notes. */
  review: ContentReview | undefined;
  pdfTexts: PdfTexts;
};

export type TurnOutcome = {
  stopReason: string;
  usage?: Record<string, number> | undefined;
  fast: boolean;
  /** The stored reply; absent when there was no text or it could not be saved. */
  messageId?: string | undefined;
};

/** Calls the provider and stores its reply, even a partial one. Never rejects: failures become the outcome. */
export async function executeTurn(
  dependencies: TurnExecutionDependencies,
  turn: RunningTurn,
  context: TurnContext,
): Promise<TurnOutcome> {
  const replyParts: string[] = [];

  const emit = (event: ProviderEvent): void => {
    if (turn.active.controller.signal.aborted) return;
    if (event.type === 'text.delta') replyParts.push(event.text);

    reportProviderEvent(dependencies, turn, event);
  };

  const outcome = await callProvider(dependencies, turn, { emit, context }).catch((error: unknown) =>
    failedOutcome(dependencies, turn, error),
  );
  const messageId = await storeReply(dependencies, turn, { text: replyParts.join(''), outcome });
  return { ...outcome, messageId };
}

function isReview({ mode, turnId }: RunningTurn, messages: StoredMessage[]) {
  const latest = messages.at(-1);
  const first = latest?.parts[0];
  return (
    !mode &&
    latest?.role === 'user' &&
    latest.meta?.turnId === turnId &&
    latest.parts.length === 1 &&
    first?.type === 'text' &&
    first.text === MEMORY_REVIEW_COMMAND
  );
}

type ProviderCall = { emit: (event: ProviderEvent) => void; context: TurnContext };

async function callProvider(
  dependencies: TurnExecutionDependencies,
  turn: RunningTurn,
  call: ProviderCall,
): Promise<TurnOutcome> {
  const { chatId, turnId, provider, active, events } = turn;
  const messages = await visibleMessages(dependencies.store, turn);
  const { signal } = active.controller;
  // Stopped before the model was called (e.g. Abort on a banned-words card): send nothing.
  if (signal.aborted) return { stopReason: 'cancelled', fast: false };

  if (isReview(turn, messages)) {
    if (!dependencies.reviewMemory) throw new Error('Memory review is unavailable.');

    const text = await dependencies.reviewMemory(turn, messages.slice(0, -1));
    call.emit({ type: 'text.delta', text });
    return { stopReason: signal.aborted ? 'cancelled' : 'end', fast: false };
  }

  const checked = await checkedMessages(dependencies, turn, messages);
  const options = await reviewOptions(dependencies.review, { chatId, turnId, recipient: provider.id }, turn.options);
  // Abort on a banned-words card stops the turn before the model is called.
  if (signal.aborted) return { stopReason: 'cancelled', fast: false };

  const notice = (message: string, code: 'graph.timeout' | 'graph.retry'): void =>
    call.emit({ type: 'notice', message, code });
  const askLimit = limitQuestion(dependencies.approvals, turn);
  const request = {
    ...turnRequest(turn, call, { messages: checked, options }),
    capture: (view: PromptView) => dependencies.prompts.save(chatId, turnId, view),
    askLimit,
  };
  const result = await graphReadScope.run({ limits: turn.limits, signal, notice, askLimit }, () =>
    answer(turn, request),
  );
  const stopReason = dependencies.watchdogs.interruption(active) ?? result.stopReason;

  if (stopReason === 'error') {
    events.append(BRIDGE_EVENT.error, { message: result.error ?? 'provider error' }, turnId);
  }

  return { stopReason, usage: result.usage, fast: result.fast === true };
}

/** The chat's model answers, after the planner and Kraken when the user sent them first. */
function answer({ provider, kraken, planner }: RunningTurn, request: TurnRequest): Promise<TurnResult> {
  const run = (own: TurnRequest): Promise<TurnResult> =>
    kraken ? answerWithKraken(provider, own) : provider.runTurn(own);
  return planner === undefined ? run(request) : answerWithPlan(provider, { ...request, planner }, run);
}

function turnRequest(
  { chatId, turnId, limits, contextWindowTokens, modelId, effort, web, mode, active }: RunningTurn,
  { emit, context: { foundNotes, project, skills } }: ProviderCall,
  checked: Pick<TurnRequest, 'messages' | 'options'>,
): TurnRequest {
  return {
    ...{ chatId, turnId, limits, contextWindowTokens, effort, web, emit },
    ...checked,
    model: modelId,
    ...(mode ? { mode } : {}),
    ...(foundNotes?.text ? { retrievalContext: foundNotes.text } : {}),
    ...(skills?.text ? { skills: skills.text } : {}),
    ...(project ? { project } : {}),
    signal: active.controller.signal,
  };
}

async function checkedMessages(
  { review, pdfTexts }: TurnExecutionDependencies,
  { chatId, turnId, provider, active, events }: RunningTurn,
  messages: StoredMessage[],
): Promise<StoredMessage[]> {
  if (!review) return messages;

  const place = { chatId, turnId, recipient: provider.id };
  const notice = (message: string): void => void events.append(BRIDGE_EVENT.notice, { message }, turnId);
  return reviewMessages({ review, pdfTexts, place, notice, signal: active.controller.signal }, messages);
}

/** The transcript as this provider may see it. The chat says so when that leaves out the message before. */
async function visibleMessages(store: ChatStore, turn: RunningTurn): Promise<StoredMessage[]> {
  const { chatId, turnId, provider, events } = turn;
  const chatMessages = await store.messages(chatId);
  const chat = await store.get(chatId);
  const visible = transcriptFor(chatMessages, provider, chat?.shares?.[provider.id]?.upTo);
  const precedingMessage = chatMessages.at(PRECEDING_MESSAGE_INDEX);

  if (precedingMessage && !visible.includes(precedingMessage)) {
    const message = `${provider.label} can't see the earlier messages in this chat, because you didn't share them.`;
    events.append(BRIDGE_EVENT.notice, { message }, turnId);
  }

  return visible;
}

function reportProviderEvent(
  { audit }: TurnExecutionDependencies,
  { chatId, turnId, provider, events }: RunningTurn,
  event: ProviderEvent,
): void {
  // Hosted tools are logged as having happened, never with the query.
  if (event.type === 'tool.start' && AUDITED_STEPS.has(event.name)) {
    void audit.record({ kind: 'tool', chatId, turnId, tool: event.name, locality: provider.locality });
  }

  const { type, data } = providerEventBody(event);
  events.append(type, data, turnId);
}

function failedOutcome(
  { watchdogs }: TurnExecutionDependencies,
  { turnId, provider, active, events }: RunningTurn,
  error: unknown,
): TurnOutcome {
  const interruption = watchdogs.interruption(active);
  if (interruption) return { stopReason: interruption, fast: false };

  // The event still gives the user the provider's message and is discarded with the chat.
  // The durable bridge log intentionally keeps neither ids nor error text from a chat.
  log.error('turn failed', { provider: provider.id });
  events.append(BRIDGE_EVENT.error, { message: (error as Error).message }, turnId);
  return { stopReason: 'error', fast: false };
}

async function storeReply(
  { store }: TurnExecutionDependencies,
  turn: RunningTurn,
  { text, outcome }: { text: string; outcome: TurnOutcome },
): Promise<string | undefined> {
  if (text === '') return undefined;

  const { chatId, turnId, provider } = turn;

  try {
    const stored = await store.append(chatId, {
      role: 'assistant',
      parts: [{ type: 'text', text }],
      meta: {
        ...(turn.graph ? { graph: turn.graph } : {}),
        turnId,
        provider: provider.id,
        model: turn.modelId,
        effort: turn.effort,
        locality: provider.locality,
        stopReason: outcome.stopReason,
        ...(outcome.fast ? { fast: true } : {}),
      },
    });
    return stored.id;
  } catch {
    turn.events.append(
      BRIDGE_EVENT.error,
      { message: 'The reply could not be saved. Copy it now and check disk space and file permissions.' },
      turnId,
    );
    log.error('could not store assistant message', { provider: provider.id });
    return undefined;
  }
}
