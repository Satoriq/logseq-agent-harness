import { quotaError } from '../usage-limit.ts';
import { randomUUID as memoryTurnId } from 'node:crypto';
import type { CompletionMetrics } from './complete.ts';
import { compactCodexSession } from './codex-compact.ts';
import { CodexModels } from './codex-models.ts';
import { CODEX_MISSING, MAX_STDERR_CHARS, NOTES_RULE } from './codex-cli-provider-constants.ts';
import { CodexMentions, type CodexMentionsOptions } from './codex-mentions.ts';
import { completeCodex } from './complete.ts';
import type { CompactRequest, CompactResult, ConsultRequest, FilterLaunch } from '../provider-types.ts';
import { compose } from '../prompt-view.ts';
import { pdfTools, pdfIndex } from '../../pdf/pdf-tools.ts';
import { isSubagentTool } from '../subagents.ts';
import { addUsage } from '../turn-usage.ts';
import { codexToolRules, directCallRules, subagentPrompt } from './codex-rules.ts';
import type { CodexOutcome, CodexRun, PreparedRun } from './codex-run.ts';
import { CodexSubagents } from './codex-subagent.ts';
import { SUBAGENT_TOOL } from './codex-subagent-constants.ts';
import { AppServerTurn } from './app-server.ts';
import { KeptCodexHome } from './kept-codex-home.ts';
import { log } from '../../observability/orchestrator-logger/index.ts';
import { cliBudget } from '../cli-budget.ts';
import { messageImages } from '../../chats/chat-store/index.ts';
import type { ChatMeta, CodexSession } from '../../chats/chat-store/index.ts';
import { CliTurnProcess } from '../cli-turn-process.ts';
import { ModelCallReporter } from '../model-call-reporter.ts';
import type { ModelInfo, Provider, SteerResult, TurnRequest, TurnResult } from '../provider-types.ts';
import { isSessionId, firstUnseenIndex, formatPriorConversation, formatTodayLine } from '../provider-utils.ts';
import { isBeforeAnswer, renderAttachedNotes, turnInfoFor } from '../turn-prompt.ts';
import { CodexEventReader } from './codex-events.ts';
import { codexArgs, createCodexProcessEnvironment } from './codex-process.ts';
import { wasCompactedSince } from './codex-session-files.ts';
import { CodexSteering } from './codex-steering.ts';
import { CodexSessions, removeUnusedCodexSessions, usageSince } from './codex-sessions.ts';
import { removeTurnFiles, writeTurnFiles } from './turn-files.ts';
import type { CodexCliOptions, CodexEvent, CodexArgsOptions } from './types.ts';
import type { CodexTurnFiles } from './turn-files.ts';
import { DEFAULT_COMPACT_SIZE } from '../../../../core/src/contracts/chat-records.ts';

export { modelsFromCatalog } from './codex-catalog.ts';
export { CODEX_DEFAULT_MODEL, CODEX_MISSING } from './codex-cli-provider-constants.ts';
export { codexArgs } from './codex-process.ts';
export type { CodexCliOptions } from './types.ts';

/** Codex ends at once with this when a session to resume can't be loaded, before sending anything. */
const MISSING_SESSION = /thread\/resume failed:.*(?:no rollout found|thread not found)/i;

/**
 * Codex through the user's local `codex` CLI and ChatGPT login.
 *
 * One process per turn; the conversation continues in a session that Codex saves in ~/.codex, next
 * to the user's own. It holds only what the orchestrator sent, already filtered for a cloud model, and
 * goes when the chat is deleted. The only tool it receives is this turn's authenticated Logseq MCP
 * server.
 */
export class CodexCliProvider implements Provider {
  readonly id = 'codex';
  readonly label = 'Codex (local CLI)';
  readonly locality = 'cloud' as const;
  /** Native hosted search, controlled per turn with `web_search`. Browser control remains unavailable in the CLI. */
  readonly webSearch = true;
  /** Codex's --image flag carries intentional user attachments. */
  readonly imageInput = true;
  readonly pdfInput = true;
  #dependencies: CodexCliOptions;
  readonly #steering = new CodexSteering();
  steer(chatId: string, turnId: string, text: string): Promise<SteerResult> {
    return this.#steering.steer(chatId, turnId, text);
  }
  #sessions: CodexSessions;
  readonly #home: KeptCodexHome;
  readonly #mentions: CodexMentions;
  readonly #filter: CodexMentions;
  readonly #models: CodexModels;

  get catalogError(): string | undefined {
    return this.#models.error;
  }

  constructor(dependencies: CodexCliOptions) {
    this.#dependencies = dependencies;
    this.#sessions = new CodexSessions(dependencies.store);
    this.#home = new KeptCodexHome(dependencies.runDir);
    this.#models = new CodexModels(dependencies);
    const quick: CodexMentionsOptions = {
      mentionPrompt: dependencies.mentionPrompt,
      cwd: dependencies.cwd,
      runDir: dependencies.runDir,
      resolveBinary: () => this.#resolveBinary(),
      complete: (request, metrics) => this.complete(request, metrics),
    };
    this.#mentions = new CodexMentions(quick);
    this.#filter = new CodexMentions(quick);
  }

  /** A resumed session only hears what came after its last reply. */
  async renewSession(chatId: string): Promise<void> {
    await this.#sessions.drop({ chatId });
  }

  /** See removeUnusedCodexSessions. */
  async forget(retainedChatMetadata: ChatMeta[]): Promise<void> {
    const binaryPath = await this.#resolveBinary();

    try {
      await removeUnusedCodexSessions({ binaryPath, cwd: this.#dependencies.cwd }, retainedChatMetadata);
    } finally {
      // After the sessions, or a turn that starts in between would index them again.
      await this.#home.retire();
    }
  }

  /** The program to run now, or null when the chosen Codex isn't installed. */
  async #resolveBinary(): Promise<string | null> {
    const configuredBinary = this.#dependencies.bin;
    return typeof configuredBinary === 'string' ? configuredBinary : configuredBinary().catch(() => null);
  }

  async models(): Promise<ModelInfo[]> {
    return this.#models.list(await this.#resolveBinary());
  }

  prepareFilter(choice?: FilterLaunch) {
    return this.#filter.prepare(choice?.model, choice?.systemPrompt);
  }

  async complete(request: ConsultRequest & { fast?: boolean }, metrics?: CompletionMetrics): Promise<string> {
    if (request.filter) return this.#filter.complete(request);

    const bin = await this.#resolveBinary();
    if (!bin) throw new Error(CODEX_MISSING);

    const { runDir, cwd } = this.#dependencies;
    const files = await writeTurnFiles(
      { runDir, turnId: memoryTurnId() },
      { systemPrompt: request.systemPrompt ?? '', images: [] },
    );

    try {
      return await completeCodex({ bin, cwd }, { ...request, systemPromptFile: files.systemPromptFile }, metrics);
    } finally {
      await removeTurnFiles(files);
    }
  }

  /** Summarize the saved thread without starting a new user turn or granting access to Logseq. */
  async compact({ chatId, model, signal }: CompactRequest): Promise<CompactResult> {
    const session = await this.#sessions.current({ chatId });

    if (!session || !isSessionId(session.id)) {
      throw new Error('Send a message to Codex in this chat before compacting.');
    }

    const binaryPath = await this.#resolveBinary();
    if (!binaryPath) throw new Error(CODEX_MISSING);

    const { cwd, contextLost } = this.#dependencies;
    await compactCodexSession({ binaryPath, cwd, home: this.#home, session, model, signal });
    contextLost?.(chatId);
    return {};
  }

  prepareWorker(choice?: Pick<TurnRequest, 'model' | 'effort'>): Promise<void> {
    return this.#mentions.prepare(choice?.model);
  }

  closeWorker(): void {
    this.#mentions.close();
    this.#filter.close();
    void this.#home.retire().catch(() => undefined);
  }

  async runTurn(turnRequest: TurnRequest): Promise<TurnResult> {
    if (turnRequest.mode === 'worker') return this.#mentions.answer(turnRequest);

    const { chatId, mode } = turnRequest;
    const binaryPath = await this.#resolveBinary();
    if (binaryPath === null) return { stopReason: 'error', error: CODEX_MISSING };

    const session = await this.#sessions.current(turnRequest);
    let outcome = await this.#attemptTurn(turnRequest, binaryPath, session);

    if (outcome.isResumeFailure) {
      // The saved session is gone, for example deleted in Codex. Nothing was sent yet.
      await this.#sessions.drop(turnRequest);
      outcome = await this.#attemptTurn(turnRequest, binaryPath, null);
    }

    // A turn that broke off may have ended before Codex saved the pages it was sent.
    if (outcome.result.stopReason !== 'end' && !isBeforeAnswer(mode)) this.#dependencies.contextLost?.(chatId);

    return outcome.result;
  }

  async #attemptTurn(
    turnRequest: TurnRequest,
    binaryPath: string,
    session: CodexSession | null,
  ): Promise<CodexOutcome> {
    const { system, prompt, passages, view, documents, available, unseenIndex, ...prepared } = await this.#prepare(
      turnRequest,
      session,
    );
    const subagents = prepared.subagents
      ? new CodexSubagents(turnRequest, (request, task) =>
          this.#runSubagent(request, { task, binaryPath, turnId: turnRequest.turnId }),
        )
      : undefined;
    const outcome = await this.#runPrepared(turnRequest, {
      ...{ binaryPath, session, system, prompt, view, available },
      images: turnRequest.messages.slice(unseenIndex).flatMap((message) => messageImages(message)),
      access: {
        turnId: turnRequest.turnId,
        pdfTools: documents,
        ...(subagents ? { chatActions: subagents } : { passages }),
      },
    }).finally(() => subagents?.close());
    if (!subagents) return outcome;

    return { ...outcome, result: { ...outcome.result, usage: addUsage(subagents.usage, outcome.result.usage) } };
  }

  /** Its cards belong to `turnId`, the reply it helps. */
  async #runSubagent(
    request: TurnRequest,
    { task, binaryPath, turnId }: { task: string; binaryPath: string; turnId: string },
  ): Promise<TurnResult> {
    const available = this.#dependencies.toolNames(undefined, true).filter(isSubagentTool);
    const { result } = await this.#runPrepared(request, {
      ...{ binaryPath, session: null, available, images: [], isSubagent: true },
      system: subagentPrompt(available),
      prompt: `${formatTodayLine(new Date(), request.web ? 'on' : 'off')}\n\n${task}`,
      access: { turnId, subagents: true },
    });
    return result;
  }

  async #runPrepared(turnRequest: TurnRequest, run: PreparedRun): Promise<CodexOutcome> {
    const { runDir, sessions } = this.#dependencies;
    const { chatId, turnId, mode, options } = turnRequest;
    const { binaryPath, session, prompt, available, isSubagent = false } = run;
    let files: CodexTurnFiles;

    try {
      files = await writeTurnFiles({ runDir, turnId }, { systemPrompt: run.system, images: run.images });
      if (run.view) turnRequest.capture?.(run.view);
    } catch (error) {
      const message = `could not prepare the message for Codex: ${(error as Error).message}`;
      return { result: { stopReason: 'error', error: message } };
    }

    const mcpSession = sessions.create({
      ...run.access,
      allowedTools: available,
      chatId,
      locality: this.locality,
      providerId: this.id,
      mode,
      auto: options?.auto,
    });

    try {
      return await this.#runCodex(turnRequest, {
        ...{ binaryPath, prompt, files, mcpSession, session, isSubagent },
        allowedTools: available,
      });
    } finally {
      sessions.revoke(mcpSession);
      await removeTurnFiles(files);
    }
  }

  async preview(request: TurnRequest) {
    return (await this.#prepare(request, await this.#sessions.current(request))).view;
  }

  async #prepare(turnRequest: TurnRequest, session: CodexSession | null) {
    const { mode, messages } = turnRequest;
    // A resumed session already holds the earlier messages and their images.
    const unseenIndex = session ? firstUnseenIndex(messages, this.id, session.turnId) : 0;
    const turnInfo = {
      ...turnInfoFor(this, turnRequest),
      ...cliBudget(turnRequest, unseenIndex),
      keepsContext: session !== null,
    };
    const documents = mode ? [] : pdfTools(messages, turnRequest.signal);
    const subagents = !mode && (await this.#dependencies.canDelegate());
    const rules = codexToolRules(mode !== undefined, subagents);
    const available = [
      ...this.#dependencies.toolNames(mode, subagents),
      ...documents.map((tool) => tool.name),
      ...(subagents ? [SUBAGENT_TOOL] : []),
    ];
    const assembled = compose(turnRequest, turnInfo, {
      base: await this.#dependencies.systemPrompt(turnInfo),
      extra: `\n\n${rules}\n${directCallRules(available)}${mode ? '' : `\n${NOTES_RULE}`}`,
      attached: await renderAttachedNotes(turnRequest, turnInfo, this.#dependencies.renderContext),
      today: formatTodayLine(new Date(), turnRequest.web ? 'on' : 'off'),
      history: formatPriorConversation(messages, unseenIndex),
      suffix: documents.length ? pdfIndex(messages) : '',
      tools: '',
    });
    return { ...assembled, documents, available, subagents, unseenIndex };
  }

  async #runCodex(request: TurnRequest, run: CodexRun): Promise<CodexOutcome> {
    const { home, isLinkBlocked, release } = await this.#home.borrow();

    try {
      const server = this.#createProcess(request, run, home);
      this.#steering.started(request, server, isLinkBlocked);
      const outcome = await this.#readTurn(request, run, server);
      // The folder itself may be what broke, so the next message starts with a new one.
      if (outcome.result.stopReason === 'error') await this.#home.retire();

      return outcome;
    } finally {
      this.#steering.ended(request.turnId);
      await release();
    }
  }

  async #readEvents(request: TurnRequest, run: CodexRun, process: CliTurnProcess) {
    const { model, emit } = request;
    const reporter = new ModelCallReporter(emit);
    const startedAt = run.isSubagent ? undefined : Date.now();
    reporter.start({ provider: this.id, model });
    const tracking = this.#sessions.track(request, run.session, (reason) => process.stop(reason));
    const reader = new CodexEventReader({
      version: this.#models.versionOf(run.binaryPath),
      request,
      reporter,
      allowedToolNames: run.allowedTools,
      sessionStarted: tracking.sessionStarted,
      turnStarted: tracking.turnStarted,
      fail: (reason) => process.fail(reason),
      stop: (reason) => {
        if (process.failure !== null) return;

        log.warn('Codex event rejected', {
          version: this.#models.versionOf(run.binaryPath),
          resumed: !!run.session,
          web: request.web,
          reason,
        });
        process.stop(reason);
      },
    });
    const exitCode = await process.run(
      (event) => reader.receive(event as CodexEvent),
      () => reader.invalidJson(),
    );
    await tracking.saved();
    return { reader, reporter, startedAt, exitCode };
  }

  async #readTurn(request: TurnRequest, run: CodexRun, process: CliTurnProcess): Promise<CodexOutcome> {
    const { reader, reporter, startedAt, exitCode } = await this.#readEvents(request, run, process);
    const turnUsage = usageSince(reader.usage, run.session?.usage);
    const usage = turnUsage ? { usage: turnUsage } : {};

    if (request.signal.aborted) {
      reporter.end({ ok: false, ...usage, error: 'cancelled' });
      return { result: { stopReason: 'cancelled', ...usage } };
    }

    reader.finishText();

    if (process.failure !== null) {
      reporter.end({ ok: false, ...usage, error: 'provider_error' });
      const usageLimit = failureLimit(process, process.failure);
      return {
        result: { stopReason: 'error', error: process.failure, ...usage, ...(usageLimit ? { usageLimit } : {}) },
      };
    }

    if (!reader.isComplete) {
      reporter.end({ ok: false, ...usage, error: 'incomplete_stream' });
      const error = `codex exited (${String(exitCode)}) without completing${process.errorTail}`;
      const isResumeFailure = run.session !== null && reader.sessionId === undefined && hasMissingSession(process);
      return { result: { stopReason: 'error', error, ...usage }, isResumeFailure };
    }

    await this.#keepSession(request, reader, startedAt);
    reporter.end({ ok: true, ...usage, ...(process instanceof AppServerTurn ? process.contextSize : undefined) });
    return { result: { stopReason: 'end', ...usage } };
  }

  #createProcess(
    { model, effort, web, mode, signal, options: chatOptions }: TurnRequest,
    run: CodexRun,
    home: string | null,
  ): CliTurnProcess {
    const { orchestratorUrl, cwd } = this.#dependencies;
    const args: CodexArgsOptions = {
      orchestratorUrl: orchestratorUrl(),
      allowedTools: run.allowedTools,
      model,
      effort,
      compact: chatOptions?.compact ?? DEFAULT_COMPACT_SIZE,
      web,
      imageGeneration: !mode && !run.isSubagent,
      systemPromptFile: run.files.systemPromptFile,
      imagePaths: run.files.imagePaths,
      resumeSessionId: run.session?.id,
      resetModel: !!run.session && run.session.model !== 'default' && model === 'default',
    };
    const environment = createCodexProcessEnvironment(run.mcpSession.token);
    const options = {
      name: 'codex',
      binaryPath: run.binaryPath,
      cwd,
      environment,
      input: run.prompt,
      signal,
      maxStderrCharacters: MAX_STDERR_CHARS,
    };

    if (home) {
      environment.CODEX_HOME = home;
      environment.HOME = home;
      return new AppServerTurn(options, args);
    }

    return new CliTurnProcess({ ...options, commandArguments: codexArgs(args) });
  }

  /** The next message continues in this session. Without `startedAt` it is a subagent's, which the chat never continues. */
  async #keepSession(turnRequest: TurnRequest, reader: CodexEventReader, startedAt: number | undefined): Promise<void> {
    const { chatId, mode, model, turnId } = turnRequest;
    const { sessionId, usage } = reader;
    if (sessionId === undefined) return;

    await this.#sessions.keep(turnRequest, { id: sessionId, model, turnId, ...(usage ? { usage } : {}) });

    if (isBeforeAnswer(mode) || startedAt === undefined) return;

    if (reader.contextChanged || (await wasCompactedSince(sessionId, startedAt))) {
      this.#dependencies.contextLost?.(chatId);
    }
  }
}

function failureLimit(process: CliTurnProcess, failure: string) {
  if (process instanceof AppServerTurn) return process.usageLimit;

  return quotaError(failure) ? {} : undefined;
}

function hasMissingSession(process: CliTurnProcess): boolean {
  return process instanceof AppServerTurn ? process.resumeFailed : MISSING_SESSION.test(process.errorTail);
}
