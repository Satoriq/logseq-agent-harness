import { NotePassages } from '../../providers/note-passages.ts';
import { limitQuestion } from '../../chats/limit-question.ts';
import { graphReadScope } from '../logseq-cli/retry.ts';
import { ORCHESTRATOR_EVENT } from '../../../../core/src/contracts/orchestrator-events.ts';
import { ToolRunner as SharedToolRunner } from '../../../../core/src/tools/tool-runner.ts';
import { omitUndefined } from '../../../../core/src/shared/objects.ts';
import { GraphError } from '../../graph/graph-reader/index.ts';
import { log } from '../../observability/orchestrator-logger/index.ts';
import { clientLabel } from '../../mcp/client-connections/index.ts';
import type { ReadLimits } from '../../chats/turn-runner/read-limits.ts';
import type { ToolResult, ToolRunnerOptions } from './types.ts';

export type { LocalTool, ToolCaller, ToolResult } from './types.ts';
export { modeAllows } from '../../../../core/src/tools/tool-runner.ts';

/**
 * Orchestrator adapter for the browser-safe runner. It preserves Orchestrator-specific error
 * classification, logging and connected-app labels without pulling Node code into core.
 */
export class ToolRunner extends SharedToolRunner {
  readonly #approvalsForLimits: ToolRunnerOptions['approvals'];
  readonly #readLimits: ReadLimitsOf | undefined;
  readonly #sink: ToolRunnerOptions['events'];

  override async run(...args: RunArguments): Promise<ToolResult> {
    const [tool, toolArguments, { chatId, turnId, mode }] = args;
    const limits = this.#readLimits?.(chatId, turnId);
    const caller = { ...args[2], ...(limits && pickDefined(limits, mode)) };
    const scopedArgs: RunArguments = [tool, toolArguments, caller];
    const read = (): Promise<ToolResult> => this.#runScoped(scopedArgs, limits?.toolChars);
    // The chat's own agent runs in the same turn, and may read what Kraken read.
    if (mode !== 'kraken' || !limits?.krakenReads) return read();

    return limits.krakenReads.run({ tool: tool.name, args: toolArguments }, read);
  }

  async #runScoped(args: RunArguments, chars: number | undefined): Promise<ToolResult> {
    const caller = args[2];
    const scoped = chars === undefined ? caller : { ...caller, toolChars: chars };

    const notice = (message: string, code: 'graph.timeout' | 'graph.retry'): void => {
      if (!caller.client) this.#sink(caller.chatId).append(ORCHESTRATOR_EVENT.notice, { message, code }, caller.turnId);
    };

    const result = await graphReadScope.run(
      {
        ...graphReadScope.getStore(),
        askLimit: limitQuestion(this.#approvalsForLimits, caller),
        signal: caller.signal ?? graphReadScope.getStore()?.signal,
        notice,
      },
      () => super.run(args[0], args[1], scoped),
    );

    // Never reuse a parent prompt for an external client or a delegated session.
    if (
      !caller.client &&
      !result.isError &&
      'passages' in caller &&
      caller.passages instanceof NotePassages &&
      ['get_page', 'get_pages', 'get_backlinks', 'search_blocks', 'search_knowledge'].includes(args[0].name)
    ) {
      return { ...result, text: caller.passages.compact(result.text, '', false) };
    }

    return result;
  }

  constructor(options: ToolRunnerOptions & { readLimits?: ReadLimitsOf }) {
    super({
      ...options,
      clientLabel: options.clientLabel ?? clientLabel,
      isExpectedError: options.isExpectedError ?? ((error): error is Error => error instanceof GraphError),
      reportUnexpected:
        options.reportUnexpected ?? ((_error, toolName) => log.error('tool failed', { tool: toolName })),
    });
    this.#sink = options.events;
    this.#approvalsForLimits = options.approvals;
    this.#readLimits = options.readLimits;
  }
}

/** An app's request has no turn here, so its own project stays as it is. */
function pickDefined(limits: ReadLimits, mode: RunArguments[2]['mode']) {
  const agent = mode === 'kraken';
  const { searchScope, project, homeProject } = limits;
  const searchLimits = agent ? (limits.agentSearchLimits ?? limits.searchLimits) : limits.searchLimits;
  return omitUndefined({
    searchScope,
    project,
    homeProject,
    searchLimits,
    reviewSearch: mode === undefined || agent ? limits.reviewSearch : undefined,
  });
}

type RunArguments = Parameters<SharedToolRunner['run']>;
type ReadLimitsOf = (chatId: string, turnId: string) => ReadLimits | undefined;
