import { MENTION_INSTRUCTIONS } from '../mention-prompt-constants.ts';
import { captureMention } from '../mention-prompt.ts';
import { ModelCallReporter } from '../model-call-reporter.ts';
import type { ConsultRequest, TurnRequest, TurnResult } from '../provider-types.ts';
import { readNumericUsage } from '../provider-utils.ts';
import type { CompletionMetrics } from './complete.ts';
import { MentionServer } from './mention-server.ts';

export type CodexMentionsOptions = {
  mentionPrompt?: () => Promise<string>;
  cwd: string;
  runDir: string;
  resolveBinary: () => Promise<string | null>;
  /** One isolated CLI run, for when the server can't take the question. */
  complete: (request: ConsultRequest & { fast?: boolean }, metrics: CompletionMetrics) => Promise<string>;
};

/** Quick @ai replies through Codex, from a server that is ready before the question comes. */
export class CodexMentions {
  readonly #options: CodexMentionsOptions;
  /** The current server, and earlier ones that still finish an answer. */
  readonly #servers = new Set<MentionServer>();
  #current: MentionServer | undefined;
  #revision = 0;
  #isClosed = false;

  constructor(options: CodexMentionsOptions) {
    this.#options = options;
  }

  /** Starts a server for the chosen model, or lets the present one go when nothing is chosen. */
  async prepare(model?: string, prompt?: string): Promise<void> {
    this.#revision += 1;
    const revision = this.#revision;
    const bin = model === undefined ? null : await this.#options.resolveBinary();
    const instructions = prompt ?? (model && (await this.#options.mentionPrompt?.())) ?? MENTION_INSTRUCTIONS;
    const isReady = await this.#matchesServer(bin, model, instructions);
    if (isReady || revision !== this.#revision || this.#isClosed) return;

    // It still finishes the answers it has.
    this.#replaceServer(bin, model, instructions);
  }

  async #matchesServer(bin: string | null, model: string | undefined, instructions: string) {
    return this.#current?.launch.bin === bin && (await this.#isReadyFor(model, instructions));
  }
  #start(bin: string, model: string, instructions: string): MentionServer {
    const { cwd, runDir } = this.#options;
    for (const server of this.#servers) if (server.closed) this.#servers.delete(server);

    const server = new MentionServer({ bin, cwd, runDir, model, instructions });
    this.#servers.add(server);
    return server;
  }

  close(): void {
    this.#isClosed = true;
    for (const server of this.#servers) server.close();
  }

  async answer(request: TurnRequest): Promise<TurnResult> {
    const { model, signal, emit } = request;
    const instructions = (await this.#options.mentionPrompt?.()) ?? MENTION_INSTRUCTIONS;
    const question = captureMention(request, instructions);
    const reporter = new ModelCallReporter(emit);
    let usage: Record<string, number> | undefined;
    reporter.start({ provider: 'codex', model });

    try {
      const text = await this.#ask(
        request,
        { question, instructions },
        {
          onText: () => reporter.firstToken(),
          onUsage: (value) => {
            usage = readNumericUsage(value);
          },
        },
      );
      signal.throwIfAborted();
      emit({ type: 'text.delta', text });
      const counts = usage ? { usage } : {};
      reporter.end({ ok: true, ...counts });
      return { stopReason: 'end', ...counts };
    } catch (error) {
      reporter.end({ ok: false, error: 'provider_error' });
      if (signal.aborted) return { stopReason: 'cancelled' };

      throw error;
    }
  }

  /** The caller owns the prompt and has already reviewed the text. No @ai instructions or chat tools. */
  complete({ model, effort = 'auto', systemPrompt = '', question, signal }: ConsultRequest): Promise<string> {
    return this.#ask(
      { model, effort, signal: signal ?? new AbortController().signal },
      { question, instructions: systemPrompt },
      {
        onText: () => {},
        onUsage: () => {},
      },
    );
  }

  async #ask(
    request: Pick<TurnRequest, 'model' | 'effort' | 'signal' | 'options'>,
    { question, instructions }: { question: string; instructions: string },
    metrics: CompletionMetrics,
  ): Promise<string> {
    const { model, effort, signal, options } = request;
    const fast = options?.fast === true;
    const server = await this.#serverFor(model, instructions);
    const answer = await server?.ask({ question, effort, signal, metrics, fast });
    signal.throwIfAborted();
    if (this.#isClosed) throw new Error('Codex service stopped');

    // Unsupported CLI or unavailable file login. Never replay an already submitted question.
    return (
      answer ?? this.#options.complete({ question, model, effort, signal, fast, systemPrompt: instructions }, metrics)
    );
  }

  async #serverFor(model: string, instructions: string): Promise<MentionServer | undefined> {
    const server = this.#current;
    if (!server || (await this.#isReadyFor(model, instructions))) return server;
    if (server.isUsable && server.launch.model !== model) return undefined;

    // At once, so that no other question can still go out under the previous login.
    server.retire();
    await this.prepare(model, instructions);
    return this.#current?.isUsable &&
      this.#current.launch.model === model &&
      this.#current.launch.instructions === instructions
      ? this.#current
      : undefined;
  }

  async #isReadyFor(model: string | undefined, instructions: string): Promise<boolean> {
    const server = this.#current;
    return (
      server?.launch.model === model &&
      server?.launch.instructions === instructions &&
      server.isUsable === true &&
      (await server.hasCurrentLogin())
    );
  }
  #replaceServer(bin: string | null, model: string | undefined, instructions: string) {
    this.#current?.retire();
    this.#current = model === undefined || bin === null ? undefined : this.#start(bin, model, instructions);
  }
}
