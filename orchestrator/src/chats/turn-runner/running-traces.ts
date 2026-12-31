import { TurnTraceRecorder } from '../../observability/turn-traces/index.ts';
import type { TraceLog } from '../../observability/turn-traces/index.ts';
import type { TurnTrace } from '../../../../core/src/observability/turn-traces.ts';
import type { RunningTurn } from './types.ts';

type TracedRequest = Pick<RunningTurn, 'chatId' | 'turnId' | 'provider' | 'modelId' | 'effort'>;

/** The recorders of the turns that run now, and the log their finished traces go to. */
export class RunningTraces {
  readonly #log: TraceLog | undefined;
  readonly #recorders = new Map<string, TurnTraceRecorder>();

  constructor(traceLog: TraceLog | undefined) {
    this.#log = traceLog;
  }

  start({ chatId, turnId, provider, modelId, effort }: TracedRequest, startedAt: number): TurnTraceRecorder {
    const { id, locality } = provider;
    const trace = new TurnTraceRecorder({ chatId, turnId, provider: id, model: modelId, locality, effort, startedAt });
    this.#recorders.set(turnId, trace);
    return trace;
  }

  recorderOf(turnId: string): TurnTraceRecorder | undefined {
    return this.#recorders.get(turnId);
  }

  /** `publish` runs while the recorder still listens, so the finished trace is its last event. */
  async finish(
    { turnId, trace }: RunningTurn,
    outcome: string,
    publish?: (finished: TurnTrace) => void,
  ): Promise<void> {
    const finished = trace.finish(outcome);
    await this.#log?.record(finished);
    publish?.(finished);
    this.#recorders.delete(turnId);
  }

  async forget(chatId: string): Promise<void> {
    await this.#log?.forget(chatId);
  }
}
