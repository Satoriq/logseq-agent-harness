import { ORCHESTRATOR_EVENT } from '../../../../core/src/contracts/orchestrator-events.ts';
import type { TurnRequest } from '../../providers/provider-types.ts';
import type { SeparateSession } from '../../providers/separate-session.ts';
import { messageText, transcriptFor } from '../chat-store/index.ts';
import type { StoredMessage } from '../chat-store/index.ts';
import type { Attempt } from './continue-mode/index.ts';
import { historyForHandoff } from './shared-history.ts';
import type { TurnExecutionDependencies } from './turn-execution.ts';
import type { RunningTurn } from './types.ts';

const PROGRESS_CHARS = 16_000;
const HISTORY_CHARS = 64_000;

const HANDOFF_TEXT = {
  reviewed: 'Continue chat context',
  checked: 'the answer that Continue checks',
  check: 'Continue progress check',
  cancelled: 'Continue cancelled.',
  noRequest: 'Continue could not find the original request.',
  withHistory: 'Continue with visible history',
  requestOnly: 'Continue with current request',
  leftOut: (label: string, count: number): string =>
    `${count} earlier message(s) were not passed to ${label}: they came from a local model, or you chose not to share them.`,
} as const;

export type ResumedMessages = { messages: StoredMessage[]; progress: string; openWork?: string };

/** Rebuild the original request, including steering. Never widen a stored share or reuse the other chat session. */
export async function resumeMessages(
  dependencies: TurnExecutionDependencies,
  turn: RunningTurn,
  attempt: Attempt,
): Promise<ResumedMessages> {
  const { provider, turnId } = turn;
  const isBackup = provider.id !== attempt.primary;
  const all = await dependencies.store.messages(turn.chatId);
  const current = all.filter((message) => message.meta?.turnId === turnId);
  const latest = currentRequest(current);
  const earlier = all.filter((message) => message.meta?.turnId !== turnId);
  const history = isBackup
    ? await backupHistory(dependencies, turn, { earlier, attempt })
    : await primaryHistory(dependencies, turn, earlier);
  const progress = current
    .filter((message) => message.role === 'assistant' && isKnownTo(provider.id, attempt, message.meta?.provider))
    .map(requestText)
    .join('\n')
    .slice(-PROGRESS_CHARS);
  const openWork = isKnownTo(provider.id, attempt, attempt.openWork?.provider) ? attempt.openWork?.text : undefined;

  if (!attempt.share || !dependencies.review) {
    return { messages: [...history, latest], progress, ...(openWork ? { openWork } : {}) };
  }

  const check = contextReview(dependencies, turn);
  const messages = isBackup ? await reviewedHistory(history, check) : history;
  return {
    messages: [...messages, latest],
    progress: await check(progress),
    ...(openWork ? { openWork: await check(openWork) } : {}),
  };
}

/** Without a share, one provider never learns what the other one wrote or what a check said about it. */
function isKnownTo(providerId: string, { share }: Attempt, writer: string | undefined): boolean {
  return share || writer === providerId;
}

/** The banned-words check, for text that another provider wrote or quoted. */
function contextReview({ review }: TurnExecutionDependencies, { chatId, turnId, provider }: RunningTurn) {
  return async (text: string): Promise<string> => {
    const place = { chatId, turnId, recipient: provider.id, what: HANDOFF_TEXT.reviewed };
    const result = await review?.reviewText(text, place);
    if (!result || result.aborted) throw new Error(HANDOFF_TEXT.cancelled);

    return result.text;
  };
}

/**
 * Whether the other provider may check an answer of this chat. A gap would look to it like missing work, so with one
 * denied block it gets nothing. The same goes for an answer that could not be reviewed.
 */
export async function mayCheck(
  { review, audit }: TurnExecutionDependencies,
  { chatId, turnId, provider }: RunningTurn,
  text: string,
): Promise<boolean> {
  const place = { chatId, turnId, recipient: provider.id, what: HANDOFF_TEXT.checked };
  const result = await review?.reviewText(text, place).catch(() => undefined);
  if (review && (!result || result.aborted || result.denied > 0)) return false;

  await audit.record({ kind: 'consent', chatId, turnId, provider: provider.id, outcome: HANDOFF_TEXT.check });
  return true;
}

async function primaryHistory(
  { store }: TurnExecutionDependencies,
  { chatId, provider }: RunningTurn,
  earlier: StoredMessage[],
): Promise<StoredMessage[]> {
  const chat = await store.get(chatId);
  return transcriptFor(earlier, { id: provider.id, locality: 'cloud' }, chat?.shares?.[provider.id]?.upTo);
}

/** A backup that goes on in its session already has the history. */
async function backupHistory(
  { store, audit }: TurnExecutionDependencies,
  turn: RunningTurn,
  { earlier, attempt }: { earlier: StoredMessage[]; attempt: Attempt },
): Promise<StoredMessage[]> {
  const { chatId, turnId, provider, events } = turn;
  const outcome = attempt.share ? HANDOFF_TEXT.withHistory : HANDOFF_TEXT.requestOnly;
  await audit.record({ kind: 'consent', chatId, provider: provider.id, outcome });
  if (!attempt.share || hasStarted(attempt.session)) return [];

  const shares = (await store.get(chatId))?.shares;
  const history = historyForHandoff(earlier, { from: attempt.primary, to: provider.id, shares });
  const leftOut = earlier.length - history.length;

  if (leftOut > 0) {
    events.append(ORCHESTRATOR_EVENT.notice, { message: HANDOFF_TEXT.leftOut(provider.label, leftOut) }, turnId);
  }

  return recentText(history);
}

function hasStarted(session: SeparateSession | undefined): boolean {
  return session?.claudeSessionId !== undefined || session?.codexSession !== undefined;
}

/** The second provider gets recent conversational text. Earlier file and image attachments stay behind. */
function recentText(history: StoredMessage[]): StoredMessage[] {
  const messages: StoredMessage[] = [];
  let remaining = HISTORY_CHARS;

  for (const message of history.toReversed()) {
    const text = requestText(message).slice(-remaining);
    if (!text) continue;

    messages.push({ ...message, parts: [{ type: 'text', text }] });
    remaining -= text.length;
    if (!remaining) break;
  }

  return messages.reverse();
}

async function reviewedHistory(
  history: StoredMessage[],
  check: (text: string) => Promise<string>,
): Promise<StoredMessage[]> {
  const messages: StoredMessage[] = [];

  for (const message of history) {
    if (message.role === 'user') messages.push(message);
    else messages.push({ ...message, parts: [{ type: 'text', text: await check(requestText(message)) }] });
  }

  return messages;
}

function requestText(message: StoredMessage): string {
  return message.parts.flatMap((part) => (part.type === 'text' ? [part.text] : [])).join('\n');
}

/** What the completion check compares the reply with: the request as this provider got it, with its text files. */
export function checkedTask(request: StoredMessage | undefined): string {
  return request ? messageText(request).trim() : '';
}

export function continuationOptions(
  attempt: Attempt | undefined,
  { progress, openWork }: Pick<ResumedMessages, 'progress' | 'openWork'>,
): Pick<TurnRequest, 'continuing' | 'separateSession'> {
  if (!attempt) return {};

  const { number, previous, session } = attempt;
  return {
    continuing: { attempt: number, previous, progress, openWork },
    ...(session ? { separateSession: session } : {}),
  };
}

function currentRequest(current: StoredMessage[]): StoredMessage {
  const users = current.filter((message) => message.role === 'user');
  const first = users[0];
  if (!first) throw new Error(HANDOFF_TEXT.noRequest);

  return { ...first, parts: [...first.parts, ...users.slice(1).flatMap((message) => message.parts)] };
}
