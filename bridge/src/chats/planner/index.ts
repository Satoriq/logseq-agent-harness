import type { Provider, ProviderEvent, TurnRequest, TurnResult } from '../../providers/provider-types.ts';
import { SeparateSession } from '../../providers/separate-session.ts';
import { addUsage } from '../../providers/turn-usage.ts';
import type { Usage } from '../../providers/turn-usage.ts';
import { MAX_PLAN_CHARS, PLANNER_STEP, PLANNER_TEXT } from './planner-constants.ts';
import { planFrom } from './planner-prompts.ts';

type Planned = { plan: string; usage: Usage };
type Answer = (request: TurnRequest) => Promise<TurnResult>;

/**
 * An agent of its own plans, then the chat's model does the work. In the panel both are the model the user chose. The
 * planner sees exactly what the chat's model may see, because both belong to one provider. A failed plan never costs
 * the user their answer.
 */
export async function answerWithPlan(
  provider: Provider,
  request: TurnRequest & { planner: string },
  answer: Answer,
): Promise<TurnResult> {
  const { planner, ...own } = request;
  const { plan, usage } = await shownPlan(provider, own, planner);
  if (request.signal.aborted) return { stopReason: 'cancelled', usage };

  const result = await answer(plan === '' ? own : { ...own, plan });
  return { ...result, usage: addUsage(usage, result.usage) };
}

/** Shows the planning as one step around everything the planner reads. */
async function shownPlan(provider: Provider, request: TurnRequest, planner: string): Promise<Planned> {
  const { emit, signal } = request;
  const step = { callId: PLANNER_STEP };
  emit({ type: 'tool.start', ...step, name: PLANNER_STEP, label: PLANNER_TEXT.step(planner) });

  try {
    const planned = await makePlan(provider, request, planner);
    const summary = planned.plan === '' ? PLANNER_TEXT.notNeeded : PLANNER_TEXT.done;
    emit({ type: 'tool.end', ...step, ok: true, summary });
    return planned;
  } catch (error) {
    emit({ type: 'tool.end', ...step, ok: false, summary: PLANNER_TEXT.failedStep });
    if (!signal.aborted) emit({ type: 'notice', message: PLANNER_TEXT.failed((error as Error).message) });

    return { plan: '', usage: {} };
  }
}

async function makePlan(provider: Provider, request: TurnRequest, planner: string): Promise<Planned> {
  const replyParts: string[] = [];
  const result = await provider.runTurn({
    ...request,
    model: planner,
    // The same model thinks as hard as the user asked. Another one may not have that effort.
    effort: planner === request.model ? request.effort : 'auto',
    mode: 'plan',
    // Notes and the open web never meet in one agent that nobody is watching.
    web: false,
    separateSession: new SeparateSession(),
    // The turn inspector shows the prompt of the answer, not this one.
    capture: undefined,
    emit: (event) => {
      if (event.type === 'text.delta') replyParts.push(event.text);
      else request.emit(ownEvent(event));
    },
  });
  if (result.stopReason !== 'end') throw new Error(result.error ?? PLANNER_TEXT.stoppedEarly);

  const reply = replyParts.join('').trim();
  if (reply === '') throw new Error(PLANNER_TEXT.noPlan);

  return { plan: planFrom(reply).slice(0, MAX_PLAN_CHARS), usage: result.usage ?? {} };
}

/** The working model numbers its calls the same way, so the planner's get names of their own. */
function ownEvent(event: ProviderEvent): ProviderEvent {
  return 'callId' in event ? { ...event, callId: `${PLANNER_STEP}-${event.callId}` } : event;
}
