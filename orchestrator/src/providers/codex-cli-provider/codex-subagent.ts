import { randomUUID } from 'node:crypto';
import { readText } from '../../../../core/src/shared/field-readers.ts';
import { errorMessage } from '../../../../core/src/shared/errors.ts';
import type { ProviderEvent, TurnRequest, TurnResult } from '../provider-types.ts';
import { SeparateSession } from '../separate-session.ts';
import { SubagentSteps } from '../subagents.ts';
import { addUsage } from '../turn-usage.ts';
import type { Usage } from '../turn-usage.ts';
import {
  isTaskTooLong,
  SUBAGENT_LABEL,
  SUBAGENT_LIMIT_MS,
  SUBAGENT_TEXT,
  SUBAGENT_TOOL_DEFINITION,
} from './codex-subagent-constants.ts';

type RunSubagent = (request: TurnRequest, task: string) => Promise<TurnResult>;

/**
 * The subagents of one Codex turn. Each is a Codex process of its own that the Orchestrator starts, so its instructions and
 * its tools are the Orchestrator's choice. Only its report goes back; its steps and cards belong to the reply it helps.
 */
export class CodexSubagents {
  readonly definitions = [SUBAGENT_TOOL_DEFINITION];
  readonly #request: TurnRequest;
  readonly #runSubagent: RunSubagent;
  readonly #steps: SubagentSteps;
  readonly #ended = new AbortController();
  #running: Promise<string> | null = null;
  #count = 0;
  #usage: Usage = {};

  constructor(request: TurnRequest, runSubagent: RunSubagent) {
    this.#request = request;
    this.#runSubagent = runSubagent;
    this.#steps = new SubagentSteps(request.emit);
  }

  /** What all of them cost, including one that failed. */
  get usage(): Usage {
    return this.#usage;
  }

  planning(): boolean {
    return false;
  }

  async run(_name: string, input: Record<string, unknown>): Promise<string> {
    const task = readText(input.task)?.trim();
    if (!task) return SUBAGENT_TEXT.noTask;
    if (isTaskTooLong(task)) return SUBAGENT_TEXT.longTask;
    if (this.#ended.signal.aborted) return SUBAGENT_TEXT.stopped;
    if (this.#running) return SUBAGENT_TEXT.busy;

    this.#running = this.#report(task);

    try {
      return await this.#running;
    } finally {
      this.#running = null;
    }
  }

  /** The turn is over, so nobody waits for a report. Resolves once the process is gone. */
  async close(): Promise<void> {
    this.#ended.abort();
    await this.#running;
  }

  async #report(task: string): Promise<string> {
    this.#count += 1;
    const id = `agent-${this.#count}`;
    this.#steps.start(id, SUBAGENT_LABEL);
    const { isDone, text } = await this.#work(id, task);
    this.#steps.finish(id, isDone);
    return text;
  }

  /** Never throws: the answer always says what happened. */
  async #work(id: string, task: string): Promise<{ isDone: boolean; text: string }> {
    const replyParts: string[] = [];

    try {
      const request = this.#requestFor(id, (text) => replyParts.push(text));
      const result = await this.#runSubagent(request, task);
      this.#usage = addUsage(this.#usage, result.usage);
      if (result.stopReason === 'cancelled') return { isDone: false, text: SUBAGENT_TEXT.stopped };
      if (result.stopReason === 'error') throw new Error(result.error);

      const report = replyParts.join('').trim();
      return { isDone: report !== '', text: report || SUBAGENT_TEXT.noReport };
    } catch (error) {
      // The reason can hold a local path or what Codex printed, so it goes to the user and not to the model.
      const reason = errorMessage(error, SUBAGENT_TEXT.unknownReason);
      this.#request.emit({ type: 'notice', message: SUBAGENT_TEXT.failedNotice(reason) });
      return { isDone: false, text: SUBAGENT_TEXT.failed };
    }
  }

  /** Its own turn id keeps its files and its process apart from those of the main agent. */
  #requestFor(id: string, addText: (text: string) => void): TurnRequest {
    const { chatId, model, effort, web, options, signal, emit } = this.#request;
    return {
      ...{ chatId, model, effort, web },
      ...(options ? { options } : {}),
      turnId: randomUUID(),
      messages: [],
      separateSession: new SeparateSession(),
      signal: AbortSignal.any([signal, this.#ended.signal, AbortSignal.timeout(SUBAGENT_LIMIT_MS)]),
      emit: (event) => {
        if (event.type === 'text.delta') addText(event.text);
        else if (isShown(event)) emit({ ...event, callId: `${id}-${event.callId}` });
      },
    };
  }
}

/** Its web searches and helpers. What it thinks stays out of the chat, and its model calls are not the chat's. */
function isShown(event: ProviderEvent): event is Extract<ProviderEvent, { type: 'tool.start' | 'tool.end' }> {
  return event.type === 'tool.start' || event.type === 'tool.end';
}
