import { GOAL_TEXT } from './goal-constants.ts';
import { GOAL_PASSES } from '../../../../core/src/contracts/chat-commands.ts';
import type { Provider, TurnRequest, TurnResult } from '../../providers/provider-types.ts';
import { addUsage } from '../../providers/turn-usage.ts';

const CONTINUING_STATUS = '\nGoal status: continuing';

type Pass = { pass: number; reply: string };

function reportsOnlyAtEnd({ claudeGoal }: TurnRequest): boolean {
  return claudeGoal?.report === 'Final report only';
}

/** Keep one Stop button, approval scope and transcript entry for the entire goal. */
export async function runGoal(provider: Provider, request: TurnRequest): Promise<TurnResult> {
  const { emit, signal, turnId } = request;
  const limit = request.claudeGoal?.runs ?? GOAL_PASSES;
  const messages = [...request.messages];
  let usage = {};

  for (let pass = 1; pass <= limit; pass++) {
    if (signal.aborted) return { stopReason: 'cancelled', usage };

    const { result, reply } = await runPass(provider, { ...request, messages: [...messages] }, pass);
    usage = addUsage(usage, result.usage);
    if (signal.aborted) return { stopReason: 'cancelled', usage };

    const isUnfinished = result.stopReason === 'end' && reply.trim().endsWith(CONTINUING_STATUS);
    if (isUnfinished && pass < limit) announceNextPass(request, pass + 1, limit);
    else releaseReport(request, reply);

    if (!isUnfinished) return { ...result, usage };

    rememberProgress(messages, provider, { turnId, pass, reply });
  }

  emit({ type: 'text.delta', text: GOAL_TEXT.paused(limit) });
  return { stopReason: 'end', usage };
}

/** One run of the goal. When only the final report is wanted, its text is kept back. */
async function runPass(
  provider: Provider,
  request: TurnRequest,
  pass: number,
): Promise<{ result: TurnResult; reply: string }> {
  const { emit, capture } = request;
  let reply = '';

  const result = await provider.runTurn({
    ...request,
    goalPass: pass,
    capture: pass === 1 ? capture : undefined,
    emit(event) {
      if (event.type === 'text.delta') {
        reply += event.text;
        if (reportsOnlyAtEnd(request)) return;
      }

      emit('callId' in event ? { ...event, callId: `goal-${pass}-${event.callId}` } : event);
    },
  });
  return { result, reply };
}

/** The text of the last run, if it was kept back. */
function releaseReport(request: TurnRequest, reply: string): void {
  if (reply && reportsOnlyAtEnd(request)) request.emit({ type: 'text.delta', text: reply });
}

function announceNextPass(request: TurnRequest, pass: number, limit: number): void {
  if (reportsOnlyAtEnd(request)) return;

  request.emit({ type: 'text.delta', text: GOAL_TEXT.separator });
  request.emit({ type: 'notice', message: GOAL_TEXT.run(pass, limit) });
}

function rememberProgress(
  messages: TurnRequest['messages'],
  provider: Provider,
  { turnId, pass, reply }: Pass & { turnId: string },
) {
  messages.push(
    {
      id: `${turnId}-progress-${pass}`,
      role: 'assistant',
      ts: Date.now(),
      parts: [{ type: 'text', text: reply }],
      meta: { turnId, provider: provider.id, locality: provider.locality },
    },
    {
      id: `${turnId}-continue-${pass}`,
      role: 'user',
      ts: Date.now(),
      meta: { turnId },
      parts: [
        {
          type: 'text',
          text: GOAL_TEXT.resume,
        },
      ],
    },
  );
}
