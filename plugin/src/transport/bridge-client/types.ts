import type { ContinueMode } from '../../../../core/src/contracts/chat-records.ts';
import type { ProjectChoice } from '../../../../core/src/contracts/projects.ts';
import type { BridgeEvent, ChatAttachment, ChatOptions, ContextItem, Effort } from '../../contracts/plugin-contracts';

export type HttpResult = { status: number; json: unknown };
export type ProxyRequest = (request: {
  url: string;
  method: string;
  headers: Record<string, string>;
  body?: string;
  timeoutMs: number;
}) => Promise<HttpResult>;
export type ConnState = { state: 'connecting' | 'live' | 'retrying'; mode: 'direct' | 'proxy'; error?: string };

export type SendInput = {
  text: string;
  /** Deliberate local files/images; the bridge validates and stores them with the chat. */
  attachments?: ChatAttachment[];
  provider: string;
  model: string;
  effort: Effort;
  context: { items?: ContextItem[]; /** Legacy bridge compatibility. */ pageUuid?: string; blockUuids?: string[] };
  /** Let the model search the web for this message. */
  web?: boolean;
  /** Ids of the skills picked for this message. The engine that answers reads their text itself. */
  skills?: string[];
  /** The page of the chat's project, null to leave it. Left out: nothing about a project is sent. */
  project?: ProjectChoice;
  /** This model plans the message first, as an agent of its own. The panel names the chat's model. */
  planner?: string;
  continueMode?: ContinueMode;
  /** Chat instructions and approval choices, plus provider-specific options when supported. */
  options?: Omit<ChatOptions, 'web'>;
  /** Optional explicit source references. Bridge chat searches happen through tools. */
  retrieved?: { uuid: string; ordinal: number }[];
};

/** Lets only the Logseq window that the Bridge works for send requests. */
export type BridgeWindowGate = {
  readonly id: string;
  /** Rejects when the Bridge works for another window. */
  ready: () => Promise<void>;
  /** The Bridge refused a request, because it works for another window now. */
  lost: () => void;
};

export type BridgeClientOptions = {
  baseUrl: string;
  token: string;
  proxy?: ProxyRequest;
  fetchImpl?: typeof fetch;
  /** Left out by the Logseq AI app, which has no window of Logseq. */
  window?: BridgeWindowGate;
  requestPolicy?: () => { timeoutMs: number; retries: number };
  onRetry?: (message: string) => void;
  prepareSave?: () => Promise<string>;
  /** The Logseq panel syncs privacy before a message is previewed or sent. */
  prepareSend?: (input: SendInput) => Promise<SendInput>;
};

export type BridgeRequest = { method: string; path: string; body?: unknown; timeoutMs?: number };

/** What else the user answered on a card. `accepted` lists the banned-words blocks to send; every other one is denied. */
export type CardAnswer = { note?: string | undefined; accepted?: readonly string[] | undefined };

/** Who follows a chat's events, and the state of the connection that brings them. */
export type ChatSubscriber = {
  onEvent: (event: BridgeEvent) => void;
  onState: (connection: ConnState) => void;
};
