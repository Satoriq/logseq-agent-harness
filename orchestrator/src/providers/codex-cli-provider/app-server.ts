import { codexLimit, quotaError, type UsageLimit } from '../usage-limit.ts';
import { access, mkdir, mkdtemp, rm, symlink } from 'node:fs/promises';
import { join } from 'node:path';
import { readFiniteNumber, readList, readRecord, readText } from '../../../../core/src/shared/field-readers.ts';
import { CliTurnProcess } from '../cli-turn-process.ts';
import type { CliTurnOptions } from '../cli-turn-process.ts';
import { isSessionId } from '../provider-utils.ts';
import { codexHomePrefix } from '../../runtime/turn-artifacts.ts';
import { codexFolder, codexLoginFile } from './codex-login.ts';
import { appServerArgs } from './codex-process.ts';
import type { CodexArgsOptions, CodexEvent } from './types.ts';

/** What Windows answers to a program that makes a symbolic link while Developer Mode is off. */
const LINK_BLOCKED = 'EPERM';

/** `home` is null when Codex has to run without the App Server. `isLinkBlocked`: Windows refused the links. */
type IsolatedHome = { home: string | null; isLinkBlocked: boolean };
type LinkSystem = { platform: NodeJS.Platform; link: (target: string, path: string, type: string) => Promise<void> };

// app-server lacks exec's --ignore-user-config. Expose only the existing file login
// and session directory, never config.toml, skills, rules or installed plugins.
export async function isolatedHome(
  runDir: string,
  env: NodeJS.ProcessEnv,
  options: Partial<LinkSystem> & { shareSessions?: boolean } = {},
): Promise<IsolatedHome> {
  const { platform, link, shareSessions } = linkOptions(options);
  const source = codexFolder(env);

  try {
    await access(codexLoginFile(env));
  } catch {
    return { home: null, isLinkBlocked: false };
  }

  const home = await mkdtemp(join(runDir, codexHomePrefix()));

  try {
    if (shareSessions) await mkdir(join(source, 'sessions'), { recursive: true, mode: 0o700 });

    for (const name of shareSessions ? ['auth.json', 'sessions'] : ['auth.json']) {
      await link(join(source, name), join(home, name), name === 'sessions' ? 'dir' : 'file');
    }

    return { home, isLinkBlocked: false };
  } catch (error) {
    await rm(home, { recursive: true, force: true });
    const isLinkBlocked = platform === 'win32' && (error as NodeJS.ErrnoException).code === LINK_BLOCKED;
    return { home: null, isLinkBlocked };
  }
}

type Emit = (event: CodexEvent) => void;
type Fields = Record<string, unknown>;
const CAMEL_CASE = /[A-Z]/gu;
const MISSING_THREAD = /no rollout found|thread not found/i;
const LIMIT_REQUEST = -2;
const LIMIT_READ_TIMEOUT = 2500;
const MODEL_LIST_REQUEST = 0;
const THREAD_REQUEST = 2;
const TURN_REQUEST = 3;
const RUNNING = TURN_REQUEST + 1;
const initialize = {
  id: 1,
  method: 'initialize',
  params: { clientInfo: { name: 'logseq_ai', version: '1' }, capabilities: { experimentalApi: true } },
};
const items = new Map([
  ['agentMessage', 'agent_message'],
  ['reasoning', 'reasoning'],
  ['plan', 'todo_list'],
  ['functionCallOutput', 'function_call_output'],
  ['webSearch', 'web_search'],
  ['mcpToolCall', 'mcp_tool_call'],
  ['imageGeneration', 'image_generation'],
  ['subAgentActivity', 'sub_agent_activity'],
  ['collabAgentToolCall', 'collab_tool_call'],
]);

export class AppServerTurn extends CliTurnProcess {
  readonly #args: CodexArgsOptions;
  readonly #prompt: string;
  readonly #cwd: string;
  #thread: string | undefined;
  #turn: string | undefined;
  #expected = 1;
  #compactItemDone = false;
  #text = new Map<string, string>();
  /** The label of each message, which its pieces don't repeat. */
  readonly #phases = new Map<unknown, unknown>();
  readonly #summaries = new Map<string, readonly string[]>();
  #usage: Record<string, unknown> | undefined;
  contextSize: { contextTokens: number; contextWindowTokens: number } | undefined;
  resumeFailed = false;
  usageLimit: UsageLimit | undefined;
  #snapshot: UsageLimit = {};
  #limitTimer?: ReturnType<typeof setTimeout>;

  #turnFailure(error: unknown, fallback: string) {
    if (!quotaError(error)) return this.stop(fallback);

    this.usageLimit = this.#snapshot;
    if (this.usageLimit.resetAtMs) return this.stop('Codex usage limit reached');

    this.#limitTimer = setTimeout(() => this.stop('Codex usage limit reached'), LIMIT_READ_TIMEOUT);
    this.send({ id: LIMIT_REQUEST, method: 'account/rateLimits/read' });
  }
  #nextId = RUNNING;
  #pending = new Map<number, (ok: boolean) => void>();
  async steer(text: string): Promise<boolean> {
    if (!this.#thread || !this.#turn || this.#expected !== RUNNING || this.failure !== null || this.#pending.size) {
      return false;
    }

    const id = this.#nextId++;
    return new Promise((resolve) => {
      this.#pending.set(id, resolve);
      this.send({
        id,
        method: 'turn/steer',
        params: {
          threadId: this.#thread,
          expectedTurnId: this.#turn,
          input: [{ type: 'text', text, text_elements: [] }],
        },
      });
    });
  }
  constructor(options: Omit<CliTurnOptions, 'commandArguments'>, args: CodexArgsOptions) {
    super({
      ...options,
      commandArguments: appServerArgs(args),
      duplex: true,
      input: `${JSON.stringify(initialize)}\n`,
    });
    this.#args = args;
    this.#prompt = options.input;
    this.#cwd = options.cwd;
  }
  override get errorTail() {
    return this.resumeFailed ? ': thread/resume failed' : '';
  }
  override run(emit: (event: CodexEvent) => void) {
    return super
      .run(
        (raw) => {
          if (this.failure !== null || this.#expected === -1) return;

          const msg = readRecord(raw);

          this.#receive(msg, emit);
        },
        () => this.stop('Invalid Codex App Server response'),
      )
      .finally(() => {
        clearTimeout(this.#limitTimer);
        for (const resolve of this.#pending.values()) resolve(false);
        this.#pending.clear();
      });
  }

  #receive(msg: Fields, emit: Emit) {
    if (this.#limitTimer) {
      this.#receiveLimit(msg);

      return;
    }

    if (msg.method === undefined && typeof msg.id === 'number' && this.#pending.has(msg.id)) {
      this.#pending.get(msg.id)?.(!msg.error && readRecord(msg.result).turnId === this.#turn);
      this.#pending.delete(msg.id);
      return;
    }

    if (msg.method === undefined) return this.#response(msg, emit);

    if (msg.id !== undefined) {
      // Never approve a server-initiated action. Graph approvals stay in the Orchestrator.
      this.send({ id: msg.id, error: { code: -32601, message: 'Unsupported request' } });
      return;
    }

    this.#receiveNotification(msg, emit);
  }
  readonly #handlers = new Map<unknown, (p: Fields, emit: Emit) => void>([
    ['item/agentMessage/delta', (p, emit) => this.#delta(p, emit)],
    ['item/reasoning/summaryTextDelta', (p, emit) => this.#summaryDelta(p, emit)],
    ['turn/completed', (p, emit) => this.#complete(readRecord(p.turn), emit)],
    ['thread/tokenUsage/updated', (p) => this.#noteUsage(readRecord(p.tokenUsage))],
  ]);
  #notification(method: unknown, p: Fields, emit: Emit) {
    // A compact request returns an empty acknowledgement. The turn ID arrives separately.
    if (this.#args.compactOnly && method === 'turn/started') {
      this.#turn = readText(readRecord(p.turn).id);
      return;
    }

    if (p.turnId && p.turnId !== this.#turn) return;

    if (method === 'item/started' || method === 'item/completed') return this.#item(method, readRecord(p.item), emit);
    if (method === 'error' && !p.willRetry) return this.#turnFailure(p.error, 'Codex reported a turn error');

    this.#handlers.get(method)?.(p, emit);
  }
  #noteUsage(usage: Fields) {
    // Only the most recent input describes the context. Totals accumulate across turns.
    const contextTokens = readFiniteNumber(readRecord(usage.last).inputTokens);
    const contextWindowTokens = readFiniteNumber(usage.modelContextWindow);
    this.contextSize =
      contextTokens !== undefined && contextTokens >= 0 && contextWindowTokens !== undefined && contextWindowTokens > 0
        ? { contextTokens, contextWindowTokens }
        : undefined;
    const t = readRecord(usage.total);
    this.#usage = {
      input_tokens: t.inputTokens,
      cached_input_tokens: t.cachedInputTokens,
      output_tokens: t.outputTokens,
      reasoning_output_tokens: t.reasoningOutputTokens,
    };
  }
  /**
   * The summary of a thought, as it is written. The parts stay apart, as in the finished item, which repeats them:
   * the event reader then sees the same text and shows it once. A part it cannot place is left to that item.
   */
  #summaryDelta(p: Fields, emit: Emit) {
    const id = readText(p.itemId);
    const delta = readText(p.delta);
    const index = readFiniteNumber(p.summaryIndex) ?? -1;
    const parts = this.#summaries.get(id ?? '') ?? [];
    if (!id || delta === undefined || !Number.isInteger(index) || index < 0 || index > parts.length) return;

    const summary = [...parts.slice(0, index), `${parts[index] ?? ''}${delta}`, ...parts.slice(index + 1)];
    this.#summaries.set(id, summary);
    emit({ type: 'item.updated', item: { type: 'reasoning', id, summary } });
  }
  #delta(p: Fields, emit: Emit) {
    const id = readText(p.itemId),
      delta = readText(p.delta);
    if (!id || delta === undefined) return this.stop('Invalid Codex text delta');

    const text = (this.#text.get(id) ?? '') + delta;
    this.#text.set(id, text);
    emit({ type: 'item.updated', item: { type: 'agent_message', id, text, phase: this.#phases.get(id) } });
  }
  #item(method: string, item: Fields, emit: Emit) {
    if (item.type === 'userMessage') return;

    if (item.type === 'contextCompaction') {
      return this.#compactionItem(method, item, emit);
    }

    const type = items.get(String(item.type));
    if (!type) return this.stop('Codex emitted an unsupported action');

    if (type === 'mcp_tool_call' && !this.#allowed(item)) {
      return this.stop('Unapproved Codex MCP call');
    }

    if (type === 'agent_message' && method === 'item/started') {
      this.#phases.set(item.id, item.phase);
      return;
    }

    const tool = type === 'collab_tool_call' ? normalizeTool(item.tool) : item.tool;

    emit({
      type: method === 'item/started' ? 'item.started' : 'item.completed',
      item: { ...item, type, tool },
    });
  }
  #allowed(item: Fields) {
    return item.server === 'lsq' && typeof item.tool === 'string' && this.#args.allowedTools.includes(item.tool);
  }
  #complete(turn: Fields, emit: Emit) {
    if (this.#turn && turn.id === this.#turn && turn.status === 'failed') {
      return this.#turnFailure(turn.error, 'Codex could not finish this turn');
    }

    if (!this.#turn || turn.id !== this.#turn || turn.status !== 'completed') {
      return this.stop('Codex could not finish this turn');
    }

    if (this.#args.compactOnly && !this.#compactItemDone) return this.stop('Codex did not confirm compaction');

    this.#expected = -1;
    emit({ type: 'turn.completed', usage: this.#usage });
    this.finish();
  }
  #response(msg: Record<string, unknown>, emit: (event: CodexEvent) => void) {
    if (msg.id !== this.#expected || !msg.result) return this.#failed(msg);

    const result = readRecord(msg.result);
    if (msg.id === 1) {
      this.#initialized();
    } else if (msg.id === MODEL_LIST_REQUEST) {
      const model = automaticModel(result);
      if (!model) return this.stop('Codex could not identify its automatic model');

      this.#openThread(model);
    } else if (msg.id === THREAD_REQUEST) {
      this.#expected = TURN_REQUEST;
      this.#startTurn(result, TURN_REQUEST, emit);
    } else if (msg.id === TURN_REQUEST) {
      if (this.#args.compactOnly) {
        this.#expected = RUNNING;
        return;
      }

      this.#turn = readText(readRecord(result.turn).id);
      if (!this.#turn) return this.stop('Missing Codex turn ID');

      this.#expected = RUNNING;
      emit({ type: 'turn.started' });
    } else this.stop('Unexpected Codex response');
  }

  #openThread(model: string) {
    const threadId = this.#args.resumeSessionId;
    this.#expected = THREAD_REQUEST;
    this.send({
      id: THREAD_REQUEST,
      method: threadId ? 'thread/resume' : 'thread/start',
      params: {
        threadId,
        cwd: this.#cwd,
        permissions: 'logseq',
        approvalPolicy: 'never',
        model: model === 'default' ? undefined : model,
      },
    });
  }

  #failed(msg: Fields) {
    this.resumeFailed =
      msg.id === THREAD_REQUEST &&
      this.#expected === THREAD_REQUEST &&
      !!this.#args.resumeSessionId &&
      MISSING_THREAD.test(String(readRecord(msg.error).message));

    if (this.resumeFailed) {
      this.finish();
      return;
    }

    if (msg.id === TURN_REQUEST && this.#expected === TURN_REQUEST) {
      return this.#turnFailure(msg.error, 'Codex could not start this turn');
    }

    return this.stop(`Codex App Server request failed at step ${this.#expected}`);
  }

  #startTurn(result: Fields, id: number, emit: Emit) {
    const thread = readText(readRecord(result.thread).id);

    if (
      !isSessionId(thread) ||
      (this.#args.resumeSessionId && thread !== this.#args.resumeSessionId) ||
      result.approvalPolicy !== 'never' ||
      !verifiedProfile(result)
    ) {
      return this.stop('Codex could not verify the Logseq privacy profile');
    }

    this.#thread = thread;
    emit({ type: 'thread.started', thread_id: thread });

    if (this.#args.compactOnly) {
      this.send({ id, method: 'thread/compact/start', params: { threadId: thread } });
      return;
    }

    this.send({
      id,
      method: 'turn/start',
      params: {
        threadId: thread,
        input: [
          ...(this.#args.imagePaths ?? []).map((path) => ({ type: 'localImage', path })),
          { type: 'text', text: this.#prompt, text_elements: [] },
        ],
      },
    });
  }
  #receiveLimit(msg: Fields) {
    if (msg.id === LIMIT_REQUEST && msg.method === undefined) {
      this.usageLimit = codexLimit(readRecord(msg.result).rateLimits);
      this.stop('Codex usage limit reached');
    }
  }
  #receiveNotification(msg: Fields, emit: Emit) {
    const p = readRecord(msg.params);

    if (msg.method === 'account/rateLimits/updated') {
      this.#snapshot = codexLimit(p.rateLimits);
      return;
    }

    if (!this.#thread || p.threadId !== this.#thread) return;

    this.#notification(msg.method, p, emit);
  }
  #compactionItem(method: string, item: Fields, emit: Emit) {
    if (method === 'item/completed') this.#compactItemDone = true;

    emit({ type: 'item.completed', item: { type: 'tool_call', id: item.id, tool: 'new_context' } });
    return;
  }
  #initialized() {
    this.send({ method: 'initialized' });
    if (this.#args.resetModel) {
      this.#expected = MODEL_LIST_REQUEST;
      this.send({ id: MODEL_LIST_REQUEST, method: 'model/list', params: {} });
    } else this.#openThread(this.#args.model);
  }
}

function automaticModel(result: Fields) {
  const automatic = readList(result.data)
    .map(readRecord)
    .find((entry) => entry.isDefault === true);
  return readText(automatic?.model) ?? readText(automatic?.id);
}

export function verifiedProfile(result: Fields) {
  const sandbox = readRecord(result.sandbox);

  return (
    readRecord(result.activePermissionProfile).id === 'logseq' &&
    sandbox.type === 'readOnly' &&
    sandbox.networkAccess === false &&
    Array.isArray(result.instructionSources) &&
    result.instructionSources.length === 0
  );
}

function normalizeTool(value: unknown) {
  return readText(value)?.replace(CAMEL_CASE, (letter) => `_${letter.toLowerCase()}`);
}

function linkOptions({
  platform = process.platform,
  link = symlink,
  shareSessions = true,
}: Partial<LinkSystem> & { shareSessions?: boolean }) {
  return { platform, link, shareSessions };
}
