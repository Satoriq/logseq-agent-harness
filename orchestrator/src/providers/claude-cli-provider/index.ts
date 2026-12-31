import { quotaError } from '../usage-limit.ts';
import { compose } from '../prompt-view.ts';
import { ChatActions, CHAT_ACTIONS } from './chat-actions.ts';
import { cliBudget, claudeWindow } from '../cli-budget.ts';
import { randomUUID } from 'node:crypto';
import { captureMention } from '../mention-prompt.ts';
import { ClaudeAppServer } from './claude-app-server.ts';
import { messageMedia } from '../../chats/chat-store/index.ts';
import type { ChatMeta } from '../../chats/chat-store/index.ts';
import type { TurnFiles } from './turn-files.ts';
import { DEFAULT_COMPACT_SIZE } from '../../../../core/src/contracts/chat-records.ts';
import { readRecord } from '../../../../core/src/shared/field-readers.ts';
import { CliTurnProcess } from '../cli-turn-process.ts';
import { ModelCallReporter } from '../model-call-reporter.ts';
import { WEB_SEARCH_OFF } from '../provider-constants.ts';
import type {
  CompactRequest,
  CompactResult,
  ConsultRequest,
  FilterLaunch,
  ModelInfo,
  Provider,
  TurnRequest,
  TurnResult,
} from '../provider-types.ts';
import { firstUnseenIndex, formatTodayLine, isSessionId, readNumericUsage } from '../provider-utils.ts';
import { isBeforeAnswer, renderAttachedNotes, turnInfoFor } from '../turn-prompt.ts';
import { claudeArgs, claudeInput, claudeHelpers, MCP_TOOL_PREFIX, WEB_TOOL } from './claude-arguments.ts';
import { ClaudeCatalog } from './claude-catalog.ts';
import { CLAUDE_CHAT_RULES, CLAUDE_TOOL_RULES } from './claude-cli-provider-constants.ts';
import { delegationRules, wantsWorkflows, WORKFLOW_TOOL } from './claude-effort.ts';
import { ReplyBlocks } from '../reply-blocks.ts';
import { ClaudeEventReader } from './claude-events.ts';
import { formatHandoff, removeUnusedSessions } from './claude-sessions.ts';
import { contextSize, isMissingConversation, resultFailure } from './claude-result.ts';
import { contextWindowOf } from './claude-usage.ts';
import { compactClaudeSession, consultClaude, createClaudeProcessEnvironment } from './toolless-claude.ts';
import { permissionActions, PERMISSION_TOOL } from './permission-tool.ts';
import { turnPermissions } from './turn-permissions.ts';
import { removeTurnFiles, turnFilesFor, writeTurnFiles } from './turn-files.ts';
import type { ClaudeArgsOptions, ClaudeCliOptions, ClaudeEvent, McpAccess } from './types.ts';
import { WEB_PAGE_TOOL } from './web-page-review-constants.ts';
import { WebPageReview } from './web-page-review.ts';

export { claudeArgs, claudeCompactArgs, claudeInput } from './claude-arguments.ts';
export { CLAUDE_MODELS } from './claude-cli-provider-constants.ts';
export { formatHandoff } from './claude-sessions.ts';
export { contextTokensOf, contextWindowOf, planUsage, retryNotice } from './claude-usage.ts';
export type { ClaudeCliOptions } from './types.ts';

/** A chat and its Kraken open pages: the user has the chat on screen and can answer the card. The others only search. */
const OPENS_WEB_PAGES: ReadonlySet<TurnRequest['mode']> = new Set([undefined, 'kraken']);
const MAX_STDERR_CHARS = 16_000;

/** One turn's claude session: the chat's own, or a new one when there is none to resume. */
type ClaudeSession = { sessionId: string; resume: boolean };

type ClaudeRun = { session: ClaudeSession; arguments: ClaudeArgsOptions; input: string };

/**
 * Claude through the user's own, unmodified `claude` binary (Pro plan), headless.
 * Regular chats continue with --resume. Quick @ai replies use an isolated, prestarted process.
 *
 * Discovery and task helpers run alongside optional Agent and WebSearch. Graph tools use /mcp,
 * reached with a token that only works for this chat and this turn.
 */
export class ClaudeCliProvider implements Provider {
  readonly id = 'claude';
  readonly label = 'Claude (Pro, claude CLI)';
  readonly locality = 'cloud' as const;
  readonly webSearch: boolean;
  /** Claude's structured stdin protocol carries image and PDF document blocks. */
  readonly imageInput = true;
  readonly pdfInput = true;
  #dependencies: ClaudeCliOptions;
  readonly #webPages: WebPageReview;
  readonly #worker = new ClaudeAppServer();
  readonly #filter = new ClaudeAppServer();
  #filterRevision = 0;
  #workerRevision = 0;
  #catalog = new ClaudeCatalog();
  #catalogBin = '';

  async #program() {
    const { bin, resolveBin, cwd, restricted, runDir } = this.#dependencies;
    return { bin: resolveBin ? await resolveBin() : bin, cwd, restricted, runDir };
  }
  readonly #windows = new Map<string, number>();

  constructor(dependencies: ClaudeCliOptions) {
    this.#dependencies = dependencies;
    this.#webPages = new WebPageReview(dependencies);
    this.webSearch = dependencies.webSearch === true;
  }

  async models(): Promise<ModelInfo[]> {
    const program = await this.#program().catch(() => null);
    if (!program) return [];

    if (this.#catalogBin !== program.bin) {
      this.#catalogBin = program.bin;
      this.#catalog = new ClaudeCatalog();
    }

    const choices = await this.#catalog.models(program, this.#dependencies.catalogTimeout);
    return choices.map((model) => ({
      ...model,
      contextWindowTokens: this.#windows.get(model.id) ?? claudeWindow(model.label),
    }));
  }

  get executablePath(): string {
    return this.#catalogBin || this.#dependencies.bin;
  }

  get catalogError(): string | undefined {
    return this.#catalog.error;
  }

  /** A resumed session only hears what came after its last reply. */
  async renewSession(chatId: string): Promise<void> {
    this.#dependencies.schedules.retain((id) => id !== chatId);
    await this.#dependencies.store.update(chatId, { claudeSessionId: undefined });
  }

  /** See removeUnusedSessions. */
  async forget(retainedChatMetadata: ChatMeta[]): Promise<void> {
    const retained = new Set(retainedChatMetadata.map((chat) => chat.id));
    this.#dependencies.schedules.retain((id) => retained.has(id));
    await removeUnusedSessions(this.#dependencies.cwd, retainedChatMetadata);
  }

  async prepareFilter(choice?: FilterLaunch) {
    const revision = ++this.#filterRevision;
    if (!choice) return this.#filter.configure();

    const program = await this.#program();
    if (revision !== this.#filterRevision) return;

    const { model, effort, systemPrompt: instructions } = choice;
    this.#filter.configure({ ...program, model, effort, instructions });
  }

  async complete(request: ConsultRequest) {
    if (!request.filter) return this.consult(request);

    const { model, effort = 'auto', systemPrompt: instructions, question, signal } = request;
    const launch = { ...(await this.#program()), model, effort, instructions };
    const answer = await this.#filter.ask(launch, question, signal ?? new AbortController().signal);
    return answer.text;
  }

  async consult(consultRequest: ConsultRequest): Promise<string> {
    return consultClaude(await this.#program(), consultRequest);
  }

  /**
   * Compresses this chat's Claude session in place: claude summarizes the earlier part and keeps
   * going in the same session. Nothing new leaves the Mac: the summary is made from what Claude
   * already saw.
   */
  async compact({ chatId, model, signal }: CompactRequest): Promise<CompactResult> {
    const sessionId = (await this.#dependencies.store.get(chatId))?.claudeSessionId;
    if (!isSessionId(sessionId)) throw new Error('Nothing to compress yet: Claude has not answered in this chat.');

    const result = await compactClaudeSession(await this.#program(), sessionId, { model, signal });
    this.#dependencies.contextLost?.(chatId);
    return result;
  }

  async prepareWorker(choice?: Pick<TurnRequest, 'model' | 'effort'>) {
    const revision = ++this.#workerRevision;
    if (!choice) return this.#worker.configure();

    const program = await this.#program();
    const instructions = await this.#dependencies.mentionPrompt?.();
    if (revision === this.#workerRevision) this.#worker.configure({ ...program, ...choice, instructions });
  }

  closeWorker() {
    this.#workerRevision++;
    this.#worker.close();
    this.#filterRevision++;
    this.#filter.close();
  }

  async #answerMention(turnRequest: TurnRequest): Promise<TurnResult> {
    const { model, effort, emit, signal } = turnRequest;
    const instructions = await this.#dependencies.mentionPrompt?.();
    const question = captureMention(turnRequest, instructions);
    const reporter = new ModelCallReporter(emit);
    reporter.start({ provider: this.id, model });

    try {
      const answer = await this.#worker.ask(
        { ...(await this.#program()), model, effort, instructions },
        question,
        signal,
      );
      signal.throwIfAborted();
      const usage = readNumericUsage(answer.usage) ?? {};
      reporter.firstToken();
      emit({ type: 'text.delta', text: answer.text });
      reporter.end({ ok: true, usage });
      return { stopReason: 'end', usage };
    } catch (error) {
      reporter.end({ ok: false, error: signal.aborted ? 'cancelled' : 'provider_error' });
      if (signal.aborted) return { stopReason: 'cancelled' };

      throw error;
    }
  }

  async runTurn(turnRequest: TurnRequest): Promise<TurnResult> {
    if (turnRequest.mode === 'worker') return this.#answerMention(turnRequest);

    const result = await this.#runSession(turnRequest);
    // The saved session is gone, for example deleted in Claude Code. Nothing was sent yet, so Continue starts a new one.
    const isGone = turnRequest.continuing !== undefined && isMissingConversation(result.error);
    return isGone ? this.#runSession(turnRequest) : result;
  }

  async #runSession(turnRequest: TurnRequest): Promise<TurnResult> {
    const { sandbox, sessions, runDir } = this.#dependencies;
    const { turnId } = turnRequest;
    const session = await this.#sessionFor(turnRequest);
    const sandboxChoice = await sandbox?.();
    const { launch, subagents, system, prompt, passages, view } = await this.#prepare(turnRequest, session.resume);
    const latest = turnRequest.messages.at(-1);
    const input = claudeInput(prompt, latest ? messageMedia(latest) : []);
    const mcpSession = this.#openMcpSession(turnRequest, {
      sessionId: session.sessionId,
      allowedTools: launch.allowedTools,
      subagents,
      passages,
    });
    const files = turnFilesFor(runDir, turnId);

    try {
      await writeTurnFiles(files, {
        systemPrompt: system,
        orchestratorUrl: this.#dependencies.orchestratorUrl(),
        token: mcpSession.token,
      });
      turnRequest.capture?.(view);
      const commandArguments = {
        ...launch,
        ...files,
        ...session,
        sandbox: sandboxChoice,
      };
      return await this.#runClaude(turnRequest, { session, arguments: commandArguments, input });
    } finally {
      sessions.revoke(mcpSession);
      await removeTurnFiles(files);
    }
  }

  /** Access to the Orchestrator's MCP tools that only works for this turn. */
  #openMcpSession(turnRequest: TurnRequest, access: McpAccess) {
    const { sessions, approvals, schedules, cwd } = this.#dependencies;
    const { chatId, turnId, mode, options } = turnRequest;
    const { sessionId, allowedTools, subagents, passages } = access;
    const permissions = turnPermissions({ webPages: this.#webPages, cwd }, turnRequest, access);
    const chatActions = mode
      ? permissions && permissionActions(permissions)
      : new ChatActions(turnRequest, { sessionId, approvals, schedules, permissions });
    const orchestratorTools = allowedTools
      .filter((name) => name.startsWith(MCP_TOOL_PREFIX))
      .map((name) => name.slice(MCP_TOOL_PREFIX.length));
    return sessions.create({
      ...(subagents ? {} : { passages }),
      allowedTools: permissions ? [...orchestratorTools, PERMISSION_TOOL.name] : orchestratorTools,
      ...(chatActions ? { chatActions } : {}),
      subagents,
      chatId,
      turnId,
      locality: this.locality,
      providerId: this.id,
      mode,
      auto: options?.auto,
    });
  }

  /** The session to use, remembered before claude runs so that deleting the chat finds its file. */
  async #sessionFor({ chatId, separateSession }: TurnRequest): Promise<ClaudeSession> {
    const { store } = this.#dependencies;
    const chat = await store.get(chatId);
    const savedSessionId = (separateSession ?? chat)?.claudeSessionId;
    const sessionId = savedSessionId ?? randomUUID();
    const knownSessions = chat?.claudeSessions ?? [];

    if (!knownSessions.includes(sessionId)) {
      await store.update(chatId, { claudeSessions: [...knownSessions, sessionId] });
    }

    return { sessionId, resume: savedSessionId !== undefined };
  }

  /** What the next request of this chat, or of the agent beside it, continues in. */
  async #keepSession({ chatId, separateSession }: TurnRequest, sessionId: string | undefined): Promise<void> {
    if (separateSession) separateSession.keepClaude(sessionId);
    else await this.#dependencies.store.update(chatId, { claudeSessionId: sessionId });
  }

  #searchesWeb({ web }: TurnRequest): boolean {
    return web && this.webSearch;
  }

  async preview(request: TurnRequest) {
    const chat = await this.#dependencies.store.get(request.chatId);
    return (await this.#prepare(request, chat?.claudeSessionId !== undefined)).view;
  }

  async #prepare(turnRequest: TurnRequest, resume: boolean) {
    const { mode } = turnRequest;
    // A resumed session still holds the pages sent before; a new one must get them all.
    const turnInfo = {
      ...turnInfoFor(this, turnRequest),
      ...cliBudget(turnRequest, resume ? firstUnseenIndex(turnRequest.messages, this.id) : 0),
      keepsContext: resume,
    };
    const subagents = this.#dependencies.restricted && !mode && (await this.#dependencies.canDelegate());
    const launch = this.#turnArguments(turnRequest, subagents);
    const assembled = compose(turnRequest, turnInfo, {
      attached: await renderAttachedNotes(turnRequest, turnInfo, this.#dependencies.renderContext),
      base: await this.#dependencies.systemPrompt(turnInfo),
      extra: `\n\n${mode ? CLAUDE_TOOL_RULES : CLAUDE_CHAT_RULES}${delegationRules(launch.allowedTools)}`,
      today: formatTodayLine(new Date(), this.#searchesWeb(turnRequest) ? 'on for this message' : WEB_SEARCH_OFF),
      history: formatHandoff(turnRequest.messages, resume),
      tools: launch.allowedTools.join(', '),
    });
    return { ...assembled, launch, subagents };
  }

  #turnArguments(
    turnRequest: TurnRequest,
    subagents: boolean,
  ): Omit<ClaudeArgsOptions, keyof TurnFiles | keyof ClaudeSession | 'sandbox'> {
    const { restricted } = this.#dependencies;
    const { model, effort, options, messages } = turnRequest;
    const web = this.#searchesWeb(turnRequest);
    const latestMessage = messages.at(-1);
    const hasMedia = latestMessage !== undefined && messageMedia(latestMessage).length > 0;
    return {
      subagents,
      allowedTools: this.#allowedTools(turnRequest, subagents),
      model,
      effort,
      restricted,
      web,
      compact: options?.compact ?? DEFAULT_COMPACT_SIZE,
      fast: options?.fast,
      ...(hasMedia ? { inputFormat: 'stream-json' as const } : {}),
    };
  }

  #allowedTools(turnRequest: TurnRequest, subagents: boolean): string[] {
    const { mode, effort } = turnRequest;
    const isLimited = mode !== undefined;
    const web = this.#searchesWeb(turnRequest);
    return [
      ...(subagents ? ['Agent'] : []),
      ...(subagents && wantsWorkflows(effort) ? [WORKFLOW_TOOL] : []),
      ...claudeHelpers(isLimited, subagents),
      ...(isLimited ? [] : CHAT_ACTIONS.map((action) => `${MCP_TOOL_PREFIX}${action.name}`)),
      ...(web && OPENS_WEB_PAGES.has(mode) ? [WEB_PAGE_TOOL] : []),
      ...this.#dependencies.toolNames(mode, subagents).map((toolName) => `${MCP_TOOL_PREFIX}${toolName}`),
      ...(web ? [WEB_TOOL] : []),
    ];
  }

  async #runClaude(turnRequest: TurnRequest, run: ClaudeRun): Promise<TurnResult> {
    const { contextLost } = this.#dependencies;
    const { chatId, model, mode, emit, signal } = turnRequest;
    const process = await this.#createProcess(run, signal);
    const reporter = new ModelCallReporter(emit);
    reporter.start({ provider: this.id, model });
    const reader = new ClaudeEventReader({
      emit,
      reply: new ReplyBlocks(turnRequest),
      reporter,
      expectedTools: new Set(run.arguments.allowedTools),
      stop: (reason) => process.stop(reason),
      contextLost: () => (isBeforeAnswer(mode) ? undefined : contextLost?.(chatId)),
    });
    const exitCode = await process.run(
      (event) => reader.receive(event as ClaudeEvent),
      () => reader.invalidJson(),
    );

    if (signal.aborted) {
      reporter.end({ ok: false, error: 'cancelled' });
      return { stopReason: 'cancelled' };
    }

    if (process.failure !== null) {
      reporter.end({ ok: false, error: 'provider_error' });
      return { stopReason: 'error', error: process.failure };
    }

    if (!reader.result) {
      reporter.end({ ok: false, error: 'incomplete_stream' });
      return {
        stopReason: 'error',
        error: `claude exited (${String(exitCode)}) without a result${process.errorTail}`,
      };
    }

    const failure = resultFailure(reader.result);
    if (failure === null) return this.#finishTurn(turnRequest, run.session, { reader, reporter });

    reporter.end({ ok: false, error: 'provider_error' });
    return this.#failTurn(turnRequest, { session: run.session, reader, failure });
  }

  async #failTurn(
    turnRequest: TurnRequest,
    { session, reader, failure }: { session: ClaudeSession; reader: ClaudeEventReader; failure: string },
  ): Promise<TurnResult> {
    if (session.resume && isMissingConversation(failure)) {
      // The saved session is gone; the next turn starts a fresh one.
      await this.#keepSession(turnRequest, undefined);
    } else if (turnRequest.continuing) {
      // claude keeps the session of a refused request too, so the next attempt has every tool result so far.
      await this.#keepSession(turnRequest, session.sessionId);
      this.#dependencies.contextLost?.(turnRequest.chatId);
    }

    const usageLimit = reader.usageLimit ?? (!reader.creditsRequired && quotaError(failure) ? {} : undefined);
    return { stopReason: 'error', error: `claude: ${failure}`, ...(usageLimit ? { usageLimit } : {}) };
  }

  async #createProcess(run: ClaudeRun, signal: AbortSignal): Promise<CliTurnProcess> {
    const { bin, cwd } = await this.#program();
    return new CliTurnProcess({
      name: 'claude',
      binaryPath: bin,
      commandArguments: claudeArgs(run.arguments),
      cwd,
      environment: createClaudeProcessEnvironment(),
      input: run.input,
      signal,
      maxStderrCharacters: MAX_STDERR_CHARS,
    });
  }

  async #finishTurn(
    turnRequest: TurnRequest,
    { sessionId, resume }: ClaudeSession,
    { reader, reporter }: { reader: ClaudeEventReader; reporter: ModelCallReporter },
  ): Promise<TurnResult> {
    const { model } = turnRequest;
    const { result, modelUsage, usage } = reader.result ?? {};
    reader.finishReply(result);

    if (!resume) await this.#keepSession(turnRequest, sessionId);

    const window = contextWindowOf(modelUsage, reader.latestCall?.model);
    if (window) this.#windows.set(model, window);

    const numericUsage = readNumericUsage(usage) ?? {};
    reporter.end({ ok: true, usage: numericUsage, ...contextSize(reader.latestCall, modelUsage) });
    return { stopReason: 'end', usage: numericUsage, ...(readRecord(usage).speed === 'fast' ? { fast: true } : {}) };
  }
}
