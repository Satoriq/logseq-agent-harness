import { rm } from 'node:fs/promises';
import { readRecord, readText } from '../../../../core/src/shared/field-readers.ts';
import { CliTurnProcess } from '../cli-turn-process.ts';
import { MENTION_INSTRUCTIONS } from '../mention-prompt-constants.ts';
import { isSessionId } from '../provider-utils.ts';
import type { Effort } from '../provider-types.ts';
import { isolatedHome, verifiedProfile } from './app-server.ts';
import { loginFingerprint } from './codex-login.ts';
import { appServerArgs, createCodexProcessEnvironment, withCodexHome } from './codex-process.ts';
import type { CompletionMetrics } from './complete.ts';
import { MentionTurn, mentionUnavailable } from './mention-turn.ts';

type Fields = Record<string, unknown>;
type Launch = { bin: string; cwd: string; runDir: string; model: string; instructions?: string };
type Pending = { resolve: (response: Fields) => void; reject: (error: Error) => void };
export type MentionQuestion = {
  question: string;
  effort: Effort;
  signal: AbortSignal;
  metrics: CompletionMetrics;
  fast?: boolean;
};

const RPC_TIMEOUT_MS = 20_000;
const METHOD_NOT_FOUND = -32_601;
const TOOL_FREE = {
  toolFree: true,
  imageGeneration: false,
  web: false,
  allowedTools: [],
  orchestratorUrl: '',
  systemPromptFile: '',
  effort: 'auto',
} as const;

/** The id of a thread that is empty, unsaved and without tools; undefined for any other. */
function emptyThreadId(result: Fields): string | undefined {
  const { id, ephemeral, turns, preview } = readRecord(result.thread);
  const isEmpty = ephemeral === true && Array.isArray(turns) && turns.length === 0 && preview === '';
  const isLocked = result.isolatedDynamicTools === true && result.approvalPolicy === 'never' && verifiedProfile(result);
  const threadId = readText(id);
  return isEmpty && isLocked && isSessionId(threadId) ? threadId : undefined;
}

/** A single CLI server with a fresh, verified, ephemeral thread for every question. */
export class MentionServer {
  readonly launch: Launch;
  readonly #environment = createCodexProcessEnvironment();
  /** Taken before Codex starts: it reads the login once and keeps it. */
  readonly #login = loginFingerprint(this.#environment);
  readonly #abort = new AbortController();
  readonly #pending = new Map<number, Pending>();
  readonly #active = new Map<string, MentionTurn>();
  // Remember only IDs until this process exits, including cancelled and unsubscribed threads.
  readonly #issued = new Set<string>();
  readonly #initialized: Promise<void>;
  #invalidThread = false;
  #isRetired = false;
  #asking = 0;
  #sequence = 0;
  #process?: CliTurnProcess;
  #spare: Promise<string | null>;

  constructor(launch: Launch) {
    this.launch = launch;
    this.#initialized = this.#start();
    this.#spare = this.#open();
  }

  /** Wait for the spare thread before starting a benchmark timer. */
  async ready(): Promise<boolean> {
    return Boolean(await this.#spare) && !this.closed;
  }

  get closed(): boolean {
    return this.#abort.signal.aborted;
  }

  /** Whether it takes new questions. A retired server only finishes the ones it has. */
  get isUsable(): boolean {
    return !this.#isRetired && !this.closed;
  }

  /** False once the user signed in to another account, or out. */
  async hasCurrentLogin(): Promise<boolean> {
    return (await this.#login) === (await loginFingerprint(this.#environment));
  }

  async #start(): Promise<void> {
    await this.#login;
    const { home } = await isolatedHome(this.launch.runDir, this.#environment, { shareSessions: false });
    if (!home) throw mentionUnavailable();

    if (this.closed) {
      await rm(home, { recursive: true, force: true });
      throw mentionUnavailable();
    }

    this.#run(home);
    await this.#call('initialize', {
      clientInfo: { name: 'logseq_ai', version: '1' },
      capabilities: { experimentalApi: true },
    });
    this.#process?.send({ method: 'initialized' });
  }

  #run(home: string): void {
    const { bin, cwd, model } = this.launch;
    this.#process = new CliTurnProcess({
      name: 'codex',
      binaryPath: bin,
      cwd,
      duplex: true,
      input: '',
      signal: this.#abort.signal,
      maxStderrCharacters: 0,
      environment: withCodexHome(this.#environment, home),
      commandArguments: appServerArgs({ ...TOOL_FREE, allowedTools: [], model }),
    });
    void this.#process
      .run(
        (message) => this.#receive(readRecord(message)),
        () => this.close(),
      )
      .finally(() => {
        this.close();
        void rm(home, { recursive: true, force: true }).catch(() => undefined);
      });
  }

  /**
   * `onReply` runs before the next message is read. The promise settles later, when messages that came in the
   * same chunk are already handled.
   */
  #call(method: string, params: Fields, onReply?: (response: Fields) => void): Promise<Fields> {
    const child = this.#process;
    if (this.closed || !child) return Promise.reject(mentionUnavailable());

    this.#sequence += 1;
    const id = this.#sequence;
    const reply = Promise.withResolvers<Fields>();
    this.#pending.set(id, {
      reject: reply.reject,
      resolve: (response) => {
        onReply?.(response);
        reply.resolve(response);
      },
    });
    const timer = setTimeout(() => reply.reject(mentionUnavailable()), RPC_TIMEOUT_MS);
    child.send({ id, method, params });
    return reply.promise.finally(() => {
      clearTimeout(timer);
      this.#pending.delete(id);
    });
  }

  /** Best effort: the thread holds nothing that outlives the process. */
  #tell(method: string, params: Fields): void {
    void this.#call(method, params).catch(() => undefined);
  }

  async #open(): Promise<string | null> {
    const { model, instructions = MENTION_INSTRUCTIONS } = this.launch;

    try {
      await this.#initialized;
      const result = await this.#call('thread/start', {
        ...(model === 'default' ? {} : { model }),
        ephemeral: true,
        environments: [],
        isolatedDynamicTools: true,
        dynamicTools: [],
        baseInstructions: instructions,
        developerInstructions: '',
      });
      return this.#issue(emptyThreadId(result));
    } catch {
      // Only the next question lost its thread. An answer on its way in another one still arrives.
      this.retire();
      return null;
    }
  }

  /** A thread that is not empty, or was used before, ends the server at once: its isolation can't be trusted. */
  #issue(threadId: string | undefined): string | null {
    if (threadId === undefined || this.#issued.has(threadId)) {
      this.#invalidThread = true;
      this.close();
      return null;
    }

    this.#issued.add(threadId);
    return threadId;
  }

  /** A null result permits the old isolated CLI path only before any question was submitted. */
  async ask(request: MentionQuestion): Promise<string | null> {
    request.signal.throwIfAborted();
    // A failed isolation check must not silently retry via the CLI fallback.
    if (this.#invalidThread) throw mentionUnavailable();
    if (!this.isUsable) return null;

    this.#asking += 1;

    try {
      const threadId = await this.#claimThread(request.signal);
      // It can also fail while this question waits.
      if (this.#invalidThread) throw mentionUnavailable();

      return threadId === null || this.closed ? null : await this.#answer(threadId, request);
    } finally {
      this.#asking -= 1;
      this.#closeWhenIdle();
    }
  }

  /** Takes the spare thread and opens the next one. A cancelled question gives its thread up unused. */
  async #claimThread(signal: AbortSignal): Promise<string | null> {
    const spare = this.#spare;
    this.#spare = this.#open();
    const cancelled = Promise.withResolvers<never>();

    const stopWaiting = (): void => {
      void spare.then((threadId) => {
        if (threadId) this.#tell('thread/unsubscribe', { threadId });
      });
      cancelled.reject(mentionUnavailable());
    };

    signal.addEventListener('abort', stopWaiting, { once: true });
    return Promise.race([spare, cancelled.promise]).finally(() => signal.removeEventListener('abort', stopWaiting));
  }

  async #answer(threadId: string, { signal, metrics, ...question }: MentionQuestion): Promise<string> {
    const turn = new MentionTurn(metrics);
    this.#active.set(threadId, turn);
    signal.addEventListener('abort', turn.fail, { once: true });

    try {
      signal.throwIfAborted();
      void this.#submit(threadId, turn, question).then(() => {
        // Cancelled before Codex had named the turn.
        if (signal.aborted) this.#interrupt(threadId, turn);
      });
      return await turn.answer;
    } catch (error) {
      this.#interrupt(threadId, turn);
      throw error;
    } finally {
      signal.removeEventListener('abort', turn.fail);
      this.#active.delete(threadId);
      this.#tell('thread/unsubscribe', { threadId });
    }
  }

  async #submit(
    threadId: string,
    turn: MentionTurn,
    { question, effort, fast }: Pick<MentionQuestion, 'question' | 'effort' | 'fast'>,
  ): Promise<void> {
    try {
      const start = {
        threadId,
        input: [{ type: 'text', text: question, text_elements: [] }],
        ...(fast ? { serviceTier: 'priority' } : {}),
        ...(effort === 'auto' ? {} : { effort: effort === 'off' ? 'none' : effort }),
      };
      // The answer can follow at once, and is only accepted for a turn with a known name.
      await this.#call('turn/start', start, (response) => turn.confirm(readText(readRecord(response.turn).id)));
    } catch {
      turn.fail();
    }
  }

  #interrupt(threadId: string, { id: turnId }: MentionTurn): void {
    if (turnId) this.#tell('turn/interrupt', { threadId, turnId });
  }

  #receive(message: Fields): void {
    if (this.closed) return;

    const { method, id } = message;
    if (id === undefined) return this.#notify(method, readRecord(message.params));

    if (method !== undefined) {
      // Never approve a server-initiated action.
      this.#process?.send({ id, error: { code: METHOD_NOT_FOUND, message: 'Unsupported request' } });
      return;
    }

    const pending = typeof id === 'number' ? this.#pending.get(id) : undefined;
    if (message.error) pending?.reject(mentionUnavailable());
    else pending?.resolve(readRecord(message.result));
  }

  #notify(method: unknown, params: Fields): void {
    const { threadId } = params;
    if (typeof threadId === 'string') this.#active.get(threadId)?.receive(method, params);
  }

  /** Takes no more questions, and closes once the ones it has are answered. */
  retire(): void {
    this.#isRetired = true;
    this.#closeWhenIdle();
  }

  #closeWhenIdle(): void {
    if (this.#isRetired && this.#asking === 0) this.close();
  }

  close(): void {
    if (this.closed) return;

    this.#abort.abort();
    for (const request of this.#pending.values()) request.reject(mentionUnavailable());
    for (const turn of this.#active.values()) turn.fail();
    this.#pending.clear();
    this.#active.clear();
  }
}
