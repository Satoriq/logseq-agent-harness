import { isolatedPrompt } from './turn-files.ts';
import { spawn } from 'node:child_process';
import { createInterface } from 'node:readline';
import { readRecord } from '../../../../core/src/shared/field-readers.ts';
import type { Effort } from '../provider-types.ts';
import { KILL_GRACE_MS } from '../provider-constants.ts';
import { MENTION_INSTRUCTIONS } from '../mention-prompt-constants.ts';
import { consultArgs } from './claude-arguments.ts';
import { createClaudeProcessEnvironment } from './toolless-claude.ts';
import type { ClaudeProgram } from './toolless-claude.ts';
import type { ClaudeEvent } from './types.ts';
import { effortArguments } from './claude-effort.ts';

type Launch = ClaudeProgram & { instructions?: string; model: string; effort: Effort };
type Answer = { text: string; usage: unknown };
const INITIALIZE = { type: 'control_request', request_id: 'warm', request: { subtype: 'initialize' } };
const START_LIMIT_MS = 10_000;

/** One initialized CLI session. Only a single question can ever reach its stdin. */
class ClaudeSlot {
  readonly #child;
  readonly #ready = Promise.withResolvers<void>();
  readonly #answer = Promise.withResolvers<Answer>();
  readonly #timer;
  #initialized = false;
  #sent = false;
  #checkedTools = false;
  #ended = false;

  readonly launch: Launch;
  constructor(launch: Launch, closed: () => void) {
    this.launch = launch;
    const { bin, cwd, model, restricted, effort } = launch;
    const file = isolatedPrompt(launch.runDir, launch.instructions);
    const args = consultArgs({
      model,
      restricted,
      systemPromptFile: file?.path,
      systemPrompt: launch.instructions ?? MENTION_INSTRUCTIONS,
      inputFormat: 'stream-json',
    });
    args.push(...effortArguments(effort));

    try {
      this.#child = spawn(bin, args, {
        cwd,
        env: createClaudeProcessEnvironment(),
        stdio: ['pipe', 'pipe', 'ignore'],
        windowsHide: true,
      });
    } catch (error) {
      void file?.remove();
      throw error;
    }

    if (file) void this.#ready.promise.then(file.remove, file.remove);

    // An unused process can exit while nobody is awaiting either promise.
    void this.#ready.promise.catch(() => undefined);
    void this.#answer.promise.catch(() => undefined);
    this.#timer = setTimeout(() => this.stop(), START_LIMIT_MS);
    this.#child.once('error', () => this.stop());
    this.#child.once('close', () => {
      this.stop();
      closed();
    });
    this.#child.stdin.on('error', () => this.stop());
    createInterface({ input: this.#child.stdout }).on('line', (line) => {
      if (this.#ended || !line.trim()) return;

      try {
        this.#receive(readRecord(JSON.parse(line)));
      } catch {
        this.stop();
      }
    });
    this.#child.stdin.write(`${JSON.stringify(INITIALIZE)}\n`);
  }

  get ended() {
    return this.#ended;
  }

  #receive(event: ClaudeEvent): void {
    if (!this.#initialized) return this.#initialize(event);
    if (!this.#sent || event.type === 'control_request') return this.stop();
    if (event.type === 'system' && event.subtype === 'init') return this.#checkTools(event.tools);
    if (event.type === 'result') this.#finish(event);
  }

  #initialize({ type, response }: ClaudeEvent): void {
    const { request_id: requestId, subtype } = readRecord(response);
    const isReady = type === 'control_response' && requestId === INITIALIZE.request_id && subtype === 'success';
    if (!isReady) return this.stop();

    clearTimeout(this.#timer);
    this.#initialized = true;
    this.#ready.resolve();
  }

  #checkTools(tools: unknown): void {
    if (Array.isArray(tools) && tools.length === 0) this.#checkedTools = true;
    else this.stop();
  }

  #finish({ subtype, is_error: isError, result, usage }: ClaudeEvent): void {
    const isAnswer = subtype === 'success' && !isError && typeof result === 'string' && result !== '';
    if (!this.#checkedTools || !isAnswer) return this.stop();

    this.#ended = true;
    this.#answer.resolve({ text: result, usage });
    // stdin is closed. Do not hold the answer while the CLI flushes and exits.
    setTimeout(() => this.#kill(), KILL_GRACE_MS).unref();
  }

  async ask(question: string, signal: AbortSignal): Promise<Answer> {
    const cancel = () => this.stop();
    signal.addEventListener('abort', cancel, { once: true });

    try {
      signal.throwIfAborted();
      await this.#ready.promise;
      signal.throwIfAborted();
      if (this.#ended || this.#sent) throw new Error('Claude session is unavailable');

      this.#sent = true;
      this.#child.stdin.end(
        `${JSON.stringify({
          type: 'user',
          message: { role: 'user', content: question },
          parent_tool_use_id: null,
        })}\n`,
      );
      return await this.#answer.promise;
    } finally {
      signal.removeEventListener('abort', cancel);
    }
  }

  stop() {
    if (this.#ended) return;

    this.#ended = true;
    clearTimeout(this.#timer);
    const error = new Error('Claude could not complete the isolated @ai request');
    this.#ready.reject(error);
    this.#answer.reject(error);
    this.#kill();
  }

  #kill() {
    if (this.#child.exitCode !== null || this.#child.signalCode !== null) return;

    this.#child.kill('SIGTERM');
    setTimeout(() => {
      if (this.#child.exitCode === null && this.#child.signalCode === null) this.#child.kill('SIGKILL');
    }, KILL_GRACE_MS).unref();
  }
}

function matches(a: Launch, b: Launch) {
  return (
    a.instructions === b.instructions &&
    a.bin === b.bin &&
    a.cwd === b.cwd &&
    a.model === b.model &&
    a.effort === b.effort &&
    a.restricted === b.restricted
  );
}

/** Orchestrator-owned Claude app service. The spare has no note, tool token, or previous conversation. */
export class ClaudeAppServer {
  #idle: ClaudeSlot | undefined;
  readonly #slots = new Set<ClaudeSlot>();
  #closed = false;

  #start(launch: Launch) {
    const slot = new ClaudeSlot(launch, () => this.#slots.delete(slot));
    this.#slots.add(slot);
    return slot;
  }

  configure(launch?: Launch) {
    if (this.#closed) return;
    if (launch && this.#idle && !this.#idle.ended && matches(this.#idle.launch, launch)) return;

    this.#idle?.stop();
    this.#idle = launch ? this.#start(launch) : undefined;
  }

  async ask(launch: Launch, question: string, signal: AbortSignal): Promise<Answer> {
    signal.throwIfAborted();
    if (this.#closed) throw new Error('Claude service stopped');
    if (!this.#idle || !matches(this.#idle.launch, launch)) return this.#start(launch).ask(question, signal);

    const slot = this.#idle.ended ? this.#start(launch) : this.#idle;
    this.#idle = undefined;
    const answer = slot.ask(question, signal);
    this.configure(launch);
    return answer;
  }

  close() {
    this.#closed = true;
    for (const slot of this.#slots) slot.stop();
    this.#idle = undefined;
  }
}
