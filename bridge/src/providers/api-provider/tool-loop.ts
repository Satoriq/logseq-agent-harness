import { LimitDeclined } from '../../chats/limit-question.ts';
import { WORK_DEFAULTS } from '../../../../core/src/contracts/work-limits.ts';
import type { ApiConversationSession, ApiResponseStep, ApiToolCall, ApiToolResult } from '../api-protocol-types.ts';
import { ModelCallReporter } from '../model-call-reporter.ts';
import { ReplyBlocks } from '../reply-blocks.ts';
import type { TurnRequest } from '../provider-types.ts';

export type ToolLoopOptions = {
  session: ApiConversationSession;
  runTool: (toolCall: ApiToolCall) => Promise<ApiToolResult>;
  request: TurnRequest;
  providerId: string;
  /** Called after each answer, so a failed or stopped turn still knows what it used. */
  onStep: (step: ApiResponseStep) => void;
};

/** Lets the model answer, runs the tools it asks for, and gives it the results until it is done. */
export async function runToolLoop({ session, runTool, request, providerId, onStep }: ToolLoopOptions): Promise<void> {
  const reply = new ReplyBlocks(request);

  const rounds = request.limits?.apiToolRounds ?? WORK_DEFAULTS.apiToolRounds;

  for (let round = 0; ; round++) {
    request.signal.throwIfAborted();
    await checkRound(request, round, rounds);

    request.signal.throwIfAborted();
    const reporter = new ModelCallReporter(request.emit, round);
    reporter.start({ provider: providerId, model: request.model });
    const step = await runStep(session, { reporter, reply, request });
    onStep(step);
    if (step.notice) request.emit({ type: 'notice', message: step.notice, code: 'provider.filter' });

    if (step.stop === 'length') {
      request.emit({
        type: 'notice',
        code: 'reply.truncated',
        message: 'The reply reached the length limit and was cut off.',
      });
    }

    if (step.toolCalls.length === 0) return reply.finish();

    reply.progress();
    const toolResults: ApiToolResult[] = [];
    for (const toolCall of step.toolCalls) toolResults.push(await runTool(toolCall));

    session.addResults(toolResults);
  }
}

async function checkRound(request: TurnRequest, round: number, rounds: number): Promise<void> {
  if (!rounds || !round || round % rounds !== 0) return;

  const detail = `Paid API limit reached after ${round} round${round === 1 ? '' : 's'}. Allow up to ${rounds} more paid API round${rounds === 1 ? '' : 's'} in this reply? Completed tools will not be replayed.`;
  if (!request.askLimit) throw new Error(detail);
  if (!(await request.askLimit({ kind: 'rounds', detail }))) throw new LimitDeclined();
}

async function runStep(
  session: ApiConversationSession,
  { reporter, reply, request }: { reporter: ModelCallReporter; reply: ReplyBlocks; request: TurnRequest },
): Promise<ApiResponseStep> {
  try {
    const step = await session.step({
      text: (delta) => {
        if (delta === '') return;

        reporter.firstToken();
        reply.add(delta);
      },
      thinking: (delta) => {
        if (delta !== '') reporter.firstToken();

        reply.thinking(delta);
      },
    });
    const { inputTokens, outputTokens, usage = { inputTokens, outputTokens } } = step;
    reporter.end({ ok: true, usage });
    return step;
  } catch (error) {
    reporter.end({ ok: false, error: request.signal.aborted ? 'cancelled' : 'provider_error' });
    throw error;
  }
}
