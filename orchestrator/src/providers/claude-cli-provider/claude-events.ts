import { claudeLimit, type UsageLimit } from '../usage-limit.ts';
import { deniedCapability } from '../../../../core/src/contracts/capability-policy.ts';
import { EventPolicy } from '../event-policy.ts';
import { SubagentSteps } from '../subagents.ts';
import { searchLabel, WebSearchEvents } from '../web-search-events.ts';
import { readList, readRecord, readText } from '../../../../core/src/shared/field-readers.ts';
import type { Data } from '../../../../core/src/shared/field-readers.ts';
import { MAX_ERROR_TEXT_CHARS } from '../../../../core/src/shared/text-limits.ts';
import { MCP_SERVER_NAME } from '../../mcp/mcp-endpoint/index.ts';
import type { ModelCallReporter } from '../model-call-reporter.ts';
import type { ReplyBlocks } from '../reply-blocks.ts';
import type { TurnRequest } from '../provider-types.ts';
import { HELPER_LABELS, DELEGATE, delegateTools, WEB_TOOL } from './claude-arguments.ts';
import { WEB_PAGE_TOOL } from './web-page-review-constants.ts';
import { WORKFLOW_TOOL } from './claude-effort.ts';
import { contextTokensOf, planUsage, retryNotice } from './claude-usage.ts';
import type { ClaudeEvent } from './types.ts';

// Claude Code renamed Task to Agent in 2.1.63, but stream-json can still use Task.
// Normalize only the exact alias, before both permission and delegate-type checks.
function canonicalTool(name: string): string {
  return name === 'Task' ? 'Agent' : name;
}

function invalidBlock(block: Data) {
  return typeof block.type !== 'string' || (block.type === 'text' && typeof block.text !== 'string');
}

function invalidInventory(tools: unknown) {
  return !Array.isArray(tools) || tools.some((t) => typeof t !== 'string' || !t.trim());
}

const WORKFLOW_LABEL = 'Run Ultracode workflow';
const NO_WORKFLOWS_NOTICE =
  'Claude Code did not offer workflows, so this message runs at Extra high instead of Ultracode.';

export type ClaudeEventOptions = {
  emit: TurnRequest['emit'];
  reply: ReplyBlocks;
  reporter: ModelCallReporter;
  /** The only tools claude may have. Any other one ends the turn. */
  expectedTools: ReadonlySet<string>;
  stop: (reason: string) => void;
  /** claude compressed the session on its own (near its limit): earlier pages may be summarized away. */
  contextLost: () => void;
};

/** Turns the events of `claude -p` into the reply, and stops a claude that has any tool but ours. */
export class ClaudeEventReader {
  readonly #policy: EventPolicy;
  invalidJson(): void {
    this.#policy.begin('jsonl');
    this.#policy.report('malformed', 'envelope', 'Invalid JSON line');
  }

  readonly #options: ClaudeEventOptions;
  readonly #text: ReplyBlocks;
  readonly #helpers = new Map<string, { callId: string; finished: boolean }>();
  readonly #agents: SubagentSteps;
  readonly #searches: WebSearchEvents;
  // Claude may request Agent(web-fetch) alongside WebSearch. The CLI explicitly denies it.
  // Keep rejected IDs for the whole turn so even late child events fail closed.
  readonly #blockedFetches = new Map<string, 'pending' | 'rejected'>();
  /** Calls whose agents still work: the call itself returns as soon as they have started. */
  readonly #workflows = new Set<string>();
  usageLimit: UsageLimit | undefined;
  creditsRequired = false;
  #receivedDeltas = false;
  #lastRetryKind: string | undefined;
  /** claude's last word on the turn. */
  result: ClaudeEvent | null = null;
  /** What the latest API call read: fresh input plus cache. That is the context the model holds now. */
  latestCall: { tokens: number; model?: string } | null = null;

  constructor(options: ClaudeEventOptions) {
    this.#policy = new EventPolicy('claude', options.stop);
    this.#options = options;
    this.#agents = new SubagentSteps(options.emit);
    this.#searches = new WebSearchEvents(options.emit);
    this.#text = options.reply;
  }

  finishReply(result: unknown): void {
    this.#text.finish(readText(result));
  }

  readonly #handlers = new Map<string, (event: ClaudeEvent) => void>([
    ['system', (event) => this.#receiveSystem(event)],
    ['stream_event', (event) => this.#receiveStream(readRecord(event.event))],
    ['assistant', (event) => this.#receiveAssistant(event)],
    [
      'user',
      (event) => {
        for (const block of contentBlocks(event)) {
          if (block.type === 'tool_result') this.#receivedDeltas = false;

          this.#receiveToolResult(block);
        }
      },
    ],
    [
      'rate_limit_event',
      (event) => {
        if (event.rate_limit_info) {
          this.creditsRequired = readRecord(event.rate_limit_info).errorCode === 'credits_required';
          this.usageLimit = claudeLimit(event.rate_limit_info);
          this.#options.emit({ type: 'plan.usage', ...planUsage(readRecord(event.rate_limit_info)) });
        }
      },
    ],
    [
      'result',
      (event) => {
        if ([...this.#blockedFetches.values()].includes('pending')) return this.#unexpectedFetchAgent();

        this.result = event;
      },
    ],
  ]);

  receive(event: ClaudeEvent): void {
    if (!this.#policy.begin(event?.type)) return;

    const denied = deniedCapability(event.type);
    if (denied) return this.#policy.report('prohibited', denied, 'Prohibited Claude operation');

    // Nested messages belong to the delegate, including its usage and partial text.
    if (event.parent_tool_use_id !== undefined && event.parent_tool_use_id !== null) {
      if (this.#blockedFetches.has(readText(event.parent_tool_use_id) ?? '')) return this.#unexpectedFetchAgent();

      this.#checkDelegateTools(event);
      return;
    }

    this.#dispatch(event);
  }

  #dispatch(event: ClaudeEvent) {
    if (event.type === 'result' && typeof event.subtype !== 'string') {
      return this.#policy.report('malformed', 'content', 'Missing result subtype');
    }

    if (event.type === 'stream_event' && typeof readRecord(event.event).type !== 'string') {
      return this.#policy.report('malformed', 'content', 'Missing stream type');
    }

    if (event.type === 'assistant' && !Array.isArray(readRecord(event.message).content)) {
      return this.#policy.report('malformed', 'content', 'Missing assistant content');
    }

    this.#route(event);
  }

  #route(event: ClaudeEvent) {
    const handler = this.#handlers.get(event.type ?? '');
    if (handler) handler(event);
    else if (
      event.type === 'tool_use' ||
      event.type === 'server_tool_use' ||
      event.type === 'tool_call' ||
      event.tool !== undefined
    ) {
      this.#policy.report('unknown_executable', 'tool', 'Unrecognized Claude tool event');
    } else this.#policy.report('unknown_informational', 'envelope', 'Unrecognized event');
  }

  #checkDelegateTools(event: ClaudeEvent): void {
    const parent = readText(event.parent_tool_use_id);

    if (event.type === 'user' && parent) {
      this.#finishDelegateTools(event, parent);
    }

    if (event.type === 'assistant') this.#checkAssistantTools(event, parent);
  }

  #checkAssistantTools(event: ClaudeEvent, parent: ReturnType<typeof readText>): void {
    const allowed = delegateTools(this.#options.expectedTools);

    for (const block of contentBlocks(event)) {
      if (block.type === 'server_tool_use' || block.type === 'tool_call') {
        return this.#policy.report('unknown_executable', 'tool', 'Unsupported Claude subagent tool block');
      }

      if (block.type !== 'tool_use') continue;
      if (!this.#checkDelegatedTool(readText(block.name) ?? '', allowed)) return;
      if (parent && block.name === WEB_PAGE_TOOL) this.#helper(block, WEB_PAGE_TOOL, parent);
    }
  }

  /** False when the subagent asked for a tool it must not have, which ends the check. */
  #checkDelegatedTool(name: string, allowed: readonly string[]): boolean {
    if (name.trim() === '') {
      this.#policy.report('malformed', 'agent', 'Missing delegated tool name');
      return true;
    }

    if (allowed.includes(name)) return true;

    this.#policy.report('prohibited', 'agent', 'Claude subagent requested a tool outside this turn’s permissions');
    return false;
  }

  #receiveSystem(event: ClaudeEvent): void {
    if (event.subtype === 'init') this.#receiveInit(event);
    if (event.subtype === 'compact_boundary') this.#options.contextLost();
    if (event.subtype === 'api_retry') this.#receiveRetry(event);
    if (event.subtype === 'task_notification') this.#finishWorkflow(event);

    // Claude's own word for something you should know, such as fast mode running out of credits.
    if (event.subtype === 'notification' && typeof event.text === 'string') {
      this.#options.emit({
        type: 'notice',
        code: 'chat.notification',
        message: event.text.slice(0, MAX_ERROR_TEXT_CHARS),
      });
    }
  }

  #finishWorkflow({ tool_use_id: callId, status }: ClaudeEvent): void {
    if (typeof callId !== 'string' || !this.#workflows.delete(callId)) return;

    this.#agents.finish(callId, status === 'completed');
  }

  #notice(message: string): void {
    this.#options.emit({ type: 'notice', message });
  }

  #receiveInit(event: ClaudeEvent): void {
    this.#policy.version(event.claude_code_version);
    const { expectedTools } = this.#options;

    if (invalidInventory(event.tools)) {
      this.#policy.report('malformed', 'init', 'Invalid tool inventory');
    }

    const unexpectedTools = readList(event.tools)
      .filter((name): name is string => typeof name === 'string' && !!name.trim())
      .map(canonicalTool)
      .filter((tool) => deniedCapability(tool) !== undefined || !expectedTools.has(tool));

    if (unexpectedTools.length > 0) {
      // Defense in depth: never let claude run with anything but our filtered tools.
      this.#policy.report(
        'prohibited',
        deniedCapability(unexpectedTools[0]) ?? 'init',
        'Claude started with tools the orchestrator did not allow',
      );
      return;
    }

    this.#checkWorkflows(event);
    this.#checkConnection(event);
  }

  /** Some plans and organizations have no workflows. The turn goes on, but not as what the user picked. */
  #checkWorkflows({ tools }: ClaudeEvent): void {
    const isMissing = this.#options.expectedTools.has(WORKFLOW_TOOL) && !readList(tools).includes(WORKFLOW_TOOL);
    if (isMissing) this.#notice(NO_WORKFLOWS_NOTICE);
  }

  /** Says when claude has no graph tools, or may bill an API key. */
  #checkConnection(event: ClaudeEvent): void {
    const orchestratorServer = readList(event.mcp_servers)
      .map(readRecord)
      .find((server) => server.name === MCP_SERVER_NAME);

    if (orchestratorServer?.status !== 'connected') {
      const status = readText(orchestratorServer?.status) ?? 'missing';
      this.#notice(
        `claude could not reach the orchestrator's tools (status: ${status}); it will answer without graph access`,
      );
    }

    const apiKeySource = readText(event.apiKeySource) ?? 'none';

    if (apiKeySource !== 'none') {
      this.#notice(
        `claude reports apiKeySource "${apiKeySource}": it may be billing an API key instead of your Pro plan`,
      );
    }
  }

  /** A stall is minutes apart and its wait grows, so say each one; quick retries only once per kind. */
  #receiveRetry(event: ClaudeEvent): void {
    const { kind, message } = retryNotice(event);
    if (kind === 'no_response' || kind !== this.#lastRetryKind) this.#notice(message);

    this.#lastRetryKind = kind;
  }

  #receiveStream(event: Data): void {
    if (event.type === 'message_start') {
      this.#receivedDeltas = false;
      this.#text.startBlock();
    }

    if (event.type === 'content_block_start') {
      if (readRecord(event.content_block).type === 'tool_use') this.#text.progress();

      this.#text.startBlock();
    }

    if (event.type === 'message_delta' && readRecord(event.delta).stop_reason === 'tool_use') {
      this.#text.progress();
    }

    if (event.type !== 'content_block_delta') return;

    this.#receiveDelta(event);
  }

  #receiveAssistant(event: ClaudeEvent): void {
    this.latestCall = contextTokensOf(event.message) ?? this.latestCall;

    for (const block of contentBlocks(event)) {
      if (invalidBlock(block)) {
        this.#policy.report('malformed', 'content', 'Invalid assistant block');
        continue;
      }

      if (block.type === 'server_tool_use' || block.type === 'tool_call') {
        return this.#policy.report('unknown_executable', 'tool', 'Unsupported Claude tool block');
      }

      if (block.type === 'tool_use') {
        this.#text.progress();
        this.#toolBlock(block);
      }

      // Fallback when partial messages are not streamed.
      if (!this.#receivedDeltas && block.type === 'text' && typeof block.text === 'string') {
        this.#options.reporter.firstToken();
        this.#text.startBlock();
        this.#text.add(block.text);
      }
    }
  }

  #toolBlock(block: Data) {
    const name = canonicalTool(readText(block.name) ?? '');

    if (!name.trim()) {
      this.#policy.report('malformed', 'tool', 'Missing tool name');
      return;
    }

    if (deniedCapability(name) || !this.#options.expectedTools.has(name)) {
      return this.#policy.report(
        'prohibited',
        deniedCapability(name) ?? 'tool',
        'Claude requested a tool outside this turn’s permissions',
      );
    }

    if (name === 'Agent') this.#receiveAgent(block);
    if (name === WORKFLOW_TOOL) this.#receiveWorkflow(block);
    if (name === WEB_TOOL) this.#receiveWebSearch(block);
    if (HELPER_LABELS.has(name)) this.#helper(block, name);
  }

  #helper(block: Data, name: string, parent?: string) {
    const id = readText(block.id);

    if (!id?.trim()) {
      this.#policy.report('malformed', 'tool', 'Claude helper is missing its call ID');
      return;
    }

    const key = JSON.stringify([parent, id]);

    if (!this.#helpers.has(key)) {
      const label = name === WEB_PAGE_TOOL ? fetchLabel(block) : (HELPER_LABELS.get(name) ?? name);
      const callId = `claude-helper-${this.#helpers.size + 1}`;
      this.#helpers.set(key, { callId, finished: false });
      this.#options.emit({ type: 'tool.start', name, callId, label });
    }
  }

  #unexpectedFetchAgent(): void {
    this.#policy.report('prohibited', 'agent', 'Claude did not confirm rejection of a blocked web agent');
  }

  #receiveAgent(block: Data): void {
    const id = readText(block.id);

    const { expectedTools } = this.#options;
    const type = readRecord(block.input).subagent_type;

    if (id?.trim() && type === 'web-fetch' && expectedTools.has('Agent') && expectedTools.has(WEB_TOOL)) {
      this.#blockedFetches.set(id, 'pending');
      return;
    }

    if (!expectedTools.has('Agent') || type !== DELEGATE) {
      return this.#policy.report('prohibited', 'agent', 'Claude requested an unavailable subagent');
    }

    if (!id) return this.#policy.report('malformed', 'agent', 'Missing call ID');

    this.#agents.start(id, 'Ask Logseq subagent');
  }

  #receiveWorkflow(block: Data): void {
    const id = readText(block.id);
    if (!id) return this.#policy.report('malformed', 'agent', 'Missing call ID');

    this.#workflows.add(id);
    this.#agents.start(id, WORKFLOW_LABEL);
  }

  /** Web searches show as steps, like the Logseq tools (those report through /mcp). */
  #receiveWebSearch({ id, input }: Data): void {
    if (typeof id !== 'string') return this.#policy.report('malformed', 'web', 'Missing search ID');

    const query = readText(readRecord(input).query);
    this.#searches.start(id, searchLabel(query ?? ''), () => this.#options.reporter.firstToken());
  }

  #finishHelper(id: string, ok: boolean, parent?: string): void {
    const helper = this.#helpers.get(JSON.stringify([parent, id]));

    if (helper && !helper.finished) {
      helper.finished = true;
      this.#options.emit({ type: 'tool.end', callId: helper.callId, ok, summary: ok ? 'done' : 'failed' });
    }
  }

  #receiveToolResult({ type, tool_use_id: callId, is_error: isError }: Data): void {
    if (type !== 'tool_result') return;

    if (typeof callId !== 'string' || !callId.trim()) {
      return this.#policy.report('malformed', 'tool', 'Missing result call ID');
    }

    if (this.#blockedFetches.has(callId)) {
      if (isError !== true) return this.#unexpectedFetchAgent();

      this.#blockedFetches.set(callId, 'rejected');
      return;
    }

    const ok = isError !== true;
    this.#finishHelper(callId, ok);

    if (!ok) this.#workflows.delete(callId);

    if (!this.#workflows.has(callId)) this.#agents.finish(callId, ok);

    this.#searches.finish(callId, ok, { summary: ok ? 'done' : 'search failed' });
  }
  #finishDelegateTools(event: ClaudeEvent, parent: string) {
    for (const block of contentBlocks(event)) {
      if (block.type === 'tool_result' && typeof block.tool_use_id === 'string') {
        this.#finishHelper(block.tool_use_id, block.is_error !== true, parent);
      }
    }
  }
  #receiveDelta(event: Data) {
    const { type, text, thinking } = readRecord(event.delta);

    if (type === 'text_delta' && typeof text === 'string') {
      this.#receivedDeltas = true;
      this.#options.reporter.firstToken();
      this.#text.add(text);
    } else if (type === 'thinking_delta' && typeof thinking === 'string') {
      this.#options.reporter.firstToken();
      this.#text.thinking(thinking);
    }
  }
}

function contentBlocks({ message }: ClaudeEvent): Data[] {
  return readList(readRecord(message).content).map(readRecord);
}

const MAX_PAGE_LABEL_CHARS = 180;

/** Activity is saved with the chat. Omit credentials, query parameters and fragments. */
function fetchLabel(block: Data): string {
  const address = readText(readRecord(block.input).url);
  if (!address || !URL.canParse(address)) return 'Fetch web page';

  const { protocol, host, pathname } = new URL(address);
  if (protocol !== 'https:' && protocol !== 'http:') return 'Fetch web page';

  const page = host + pathname;
  return `Fetch ${page.length > MAX_PAGE_LABEL_CHARS ? `${page.slice(0, MAX_PAGE_LABEL_CHARS)}…` : page}`;
}
