import { HTTP_STATUS } from '../../../../core/src/contracts/http-status.ts';
import { omitUndefined } from '../../../../core/src/shared/objects.ts';
import { TurnError } from './turn-error.ts';
import { randomUUID } from 'node:crypto';
import type { Effort } from '../../providers/provider-types.ts';
import { ORCHESTRATOR_EVENT } from '../../../../core/src/contracts/orchestrator-events.ts';
import type { EventLog } from '../chat-event-log/index.ts';
import type { ChatMeta, ChatStore, QueuedTurn } from '../chat-store/index.ts';
import { requestLabel } from '../turn-request-formatting/index.ts';
import type { PreparedTurn, QueuedDone, StartedTurn, StartTurnInput } from './types.ts';

export function checkRequestGraph(current: string | null | undefined, submitted: string | null | undefined): void {
  if (current !== submitted) {
    throw new TurnError(HTTP_STATUS.conflict, 'The graph changed. Open the original graph and send the message again.');
  }
}

/** What the user switched on for one message. Stored only when it is on. */
export function switchedOn({ web, planner }: Pick<StartTurnInput, 'web' | 'planner'>): {
  web?: true;
  planner?: string;
} {
  return {
    ...(web === true ? { web: true } : {}),
    ...(planner ? { planner } : {}),
  };
}

/** Request fields that are stored, and restored, only when they were given. */
function optionalFields(
  source: StartTurnInput | QueuedTurn,
): Omit<Partial<QueuedTurn>, 'id' | 'queuedAt' | 'graph' | 'text' | 'providerId' | 'effort' | 'contextUuids'> {
  const { attachments, contextItems, options } = source;
  return {
    ...(attachments && attachments.length > 0
      ? { attachments: attachments.map((attachment) => ({ ...attachment })) }
      : {}),
    ...(source.model ? { model: source.model } : {}),
    ...(source.retrieved ? { retrieved: source.retrieved.map((ref) => ({ ...ref })) } : {}),
    ...(source.skills ? { skills: [...source.skills] } : {}),
    ...omitUndefined({ project: source.project }),
    ...(contextItems ? { contextItems: contextItems.map((item) => ({ ...item })) } : {}),
    ...switchedOn(source),
    ...omitUndefined({ continueMode: source.continueMode }),
    ...(options ? { options: { ...options } } : {}),
    ...(source.mode ? { mode: source.mode } : {}),
    ...(source.display ? { display: source.display } : {}),
  };
}

export function queuedTurnFrom(input: StartTurnInput): QueuedTurn {
  return {
    id: randomUUID(),
    queuedAt: Date.now(),
    text: input.text,
    providerId: input.providerId,
    effort: input.effort,
    contextUuids: [...input.contextUuids],
    ...optionalFields(input),
  };
}

export function turnInputFrom(queuedTurn: QueuedTurn): StartTurnInput {
  return {
    text: queuedTurn.text,
    providerId: queuedTurn.providerId,
    effort: queuedTurn.effort as Effort,
    contextUuids: queuedTurn.contextUuids,
    ...optionalFields(queuedTurn),
  };
}

/** Lets the @ai worker await a request that was initially queued. */
export class QueuedCompletions {
  readonly #byTurn = new Map<string, QueuedDone>();

  waitFor(turnId: string): Promise<void> {
    const existing = this.#byTurn.get(turnId);
    if (existing) return existing.done;

    const { promise: done, resolve } = Promise.withResolvers<void>();
    this.#byTurn.set(turnId, { done, resolve });
    return done;
  }

  finish(turnId: string): void {
    const completion = this.#byTurn.get(turnId);
    this.#byTurn.delete(turnId);
    completion?.resolve();
  }
}

type QueueDependencies = { store: ChatStore; events: EventLog; completions: QueuedCompletions };
type AcceptedRequest = { input: StartTurnInput; prepared: PreparedTurn; graph: string | null | undefined };

/** Stores a request behind the ones that run or wait in its chat, and tells the panel its place. */
export async function enqueueTurn(
  { store, events, completions }: QueueDependencies,
  chat: ChatMeta,
  { input, prepared, graph }: AcceptedRequest,
): Promise<StartedTurn> {
  const queue = chat.queue ?? [];
  const { limits, provider, modelId } = prepared;

  if (limits.queueSize && queue.length >= limits.queueSize) {
    throw new TurnError(
      HTTP_STATUS.conflict,
      `Queue limit reached (${limits.queueSize}). Increase it under Limits and timeouts.`,
    );
  }

  const queuedTurn = { ...queuedTurnFrom(input), graph };
  const { id, queuedAt } = queuedTurn;
  const position = queue.length + 1;
  await store.update(chat.id, { queue: [...queue, queuedTurn] });
  const done = completions.waitFor(id);
  const place = { id, position, text: requestLabel(queuedTurn), queuedAt, provider: provider.id, model: modelId };
  events.append(ORCHESTRATOR_EVENT.turnQueued, place, id);
  return { turnId: id, done, queued: true, queuePosition: position };
}
