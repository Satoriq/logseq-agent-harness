import type { ApprovalView } from '../../../core/src/contracts/approval.ts';
import type { SendInput } from '../../src/transport/orchestrator-client/index.ts';
import type { TurnRecord } from '../agent/turn-record.ts';
import { PracticePanel } from '../practice/practice-panel.ts';
import type { CardDecision } from '../practice/practice-panel.ts';
import type { PracticePlace } from '../practice/practice-place.ts';
import { ENGINE, LAB_TEXT } from './harness-constants.ts';
import type { EngineName } from './harness-constants.ts';
import type { ModelRequest } from './model-request.ts';
import type { ModelBlock, ModelFailure, OpenRequest, RequestSource } from './request-queue.ts';

const SHORT_WAIT_MS = 50;
/** The Orchestrator's tools have small letters. Those of Claude Code itself, such as WebFetch, begin with a capital one. */
const CLAUDE_TOOL = /^[A-Z]/u;

/** What the user does with the cards of one call. Null leaves a card open. */
export type LabUser = (view: ApprovalView) => Promise<CardDecision | null> | CardDecision | null;

export type ToolCall = readonly [tool: string, input: Record<string, unknown>];

export const ACCEPT: CardDecision = { answer: 'apply' };
const acceptAll: LabUser = () => ACCEPT;

/** Where the panel of the lab is, and who plays the models. */
export type ChatParts = { place: PracticePlace; models: Readonly<Record<EngineName, RequestSource>> };

/** One answer of the assistant, in which a check says what the model does. */
export class LabTurn {
  readonly record: TurnRecord;
  /** Everything that the model was sent for this answer, one request after another. */
  readonly requests: ModelRequest[] = [];
  readonly #chat: LabChat;
  #open: OpenRequest;

  constructor(chat: LabChat, record: TurnRecord, open: OpenRequest) {
    this.#chat = chat;
    this.record = record;
    this.#open = open;
    this.requests.push(open.request);
  }

  /** What the model was sent with the message, before it did anything. */
  get first(): ModelRequest {
    return this.requests[0] as ModelRequest;
  }

  /** The model says this, and the answer goes on. */
  async #reply(blocks: readonly ModelBlock[]): Promise<ModelRequest> {
    this.#open.answer(blocks);
    await this.resume();
    return this.#open.request;
  }

  /** The model calls several tools at once. Returns what each one gives back. */
  async callAll(calls: readonly ToolCall[], user: LabUser = acceptAll): Promise<string[]> {
    this.#chat.user = user;
    const { length } = this.requests;
    const blocks = calls.map(([tool, input], index) => ({
      ...{ type: 'tool_use' as const, id: `toolu_${Date.now()}_${length}_${index}` },
      ...{ name: this.#chat.toolName(tool), input },
    }));
    return (await this.#reply(blocks)).results;
  }

  /** The model calls one tool. Returns what it gets back, word for word. */
  async call(tool: string, input: Record<string, unknown>, user: LabUser = acceptAll): Promise<string> {
    return (await this.callAll([[tool, input]], user)).join('\n');
  }

  /** The model calls a tool, and nobody waits for the result, for example because a card stays open. */
  start(tool: string, input: Record<string, unknown>, user: LabUser): void {
    this.#chat.user = user;
    this.#open.answer([{ type: 'tool_use', id: `toolu_${Date.now()}`, name: this.#chat.toolName(tool), input }]);
  }

  /** The model's server answers with an error. */
  refuse(failure: ModelFailure): void {
    this.#open.refuse(failure);
  }

  /** The model's server refuses everything until the program gives up. It may ask several times, or another model. */
  async refuseAll(failure: ModelFailure): Promise<void> {
    let isOver = false;
    void this.record.done.then(() => (isOver = true));

    while (!isOver) {
      this.refuse(failure);
      await this.resume().catch(() => undefined);
      // The end of the answer is told a moment before or after the last request.
      await Promise.race([this.record.done, new Promise((resolve) => setTimeout(resolve, SHORT_WAIT_MS))]);
    }
  }

  /** Waits until the model is asked again. */
  async resume(): Promise<void> {
    this.#open = await this.#chat.nextRequest(this.record);
    this.requests.push(this.#open.request);
  }

  /** The model says its last words. */
  async end(text: string = LAB_TEXT.done): Promise<TurnRecord> {
    this.#open.answer([{ type: 'text', text }]);
    await this.record.done;
    return this.record;
  }
}

/** One chat as the panel shows it. Whatever the user asks for, the check decides what the model answers. */
export class LabChat {
  readonly id: string;
  readonly views: ApprovalView[] = [];
  user: LabUser = acceptAll;
  readonly #parts: ChatParts;
  readonly #panel: PracticePanel;
  /** The messages tell the requests of two chats apart. */
  readonly #texts: string[] = [];
  /** Who gets the next message. */
  #engine: EngineName;

  private constructor(id: string, parts: ChatParts, engine: EngineName) {
    this.id = id;
    this.#engine = engine;
    this.#parts = parts;
    this.#panel = new PracticePanel(parts.place, null, ({ view }) => {
      this.views.push(view);
      return this.user(view);
    });
    this.follow();
  }

  static async open(parts: ChatParts, engine: EngineName, id?: string): Promise<LabChat> {
    const { client } = parts.place.orchestrator;
    return new LabChat(id ?? (await client.createChat(LAB_TEXT.chat)).id, parts, engine);
  }

  /** The user chooses another model in the middle of the chat. */
  switchTo(engine: EngineName): void {
    this.#engine = engine;
  }

  /** The name under which the model knows a tool. */
  toolName(tool: string): string {
    return CLAUDE_TOOL.test(tool) ? tool : `${ENGINE[this.#engine].toolPrefix}${tool}`;
  }

  /** Listens again, for example after the Orchestrator was started anew. */
  follow(): void {
    this.#panel.follow(this.id);
  }

  close(): void {
    this.#panel.close();
  }

  /** The next request of this chat. Fails at once when the answer ends without one. */
  async nextRequest(record: TurnRecord): Promise<OpenRequest> {
    const stop = new AbortController();
    void record.done.then(() => stop.abort());
    return this.#parts.models[this.#engine].nextRequest({
      signal: stop.signal,
      isWanted: ({ messages }) => messages.some(({ text }) => this.#texts.some((words) => text.includes(words))),
    });
  }

  /** Sends a message without waiting for the model. */
  send(text: string, more: Partial<SendInput> = {}): Promise<TurnRecord> {
    this.#texts.push(text);
    return this.#panel.send(this.id, { ...ENGINE[this.#engine].choice, context: {}, retrieved: [], text, ...more });
  }

  /** Sends a message and waits until the model is asked. */
  async say(text: string = LAB_TEXT.ask, more: Partial<SendInput> = {}): Promise<LabTurn> {
    const record = await this.send(text, more);
    return new LabTurn(this, record, await this.nextRequest(record));
  }
}
