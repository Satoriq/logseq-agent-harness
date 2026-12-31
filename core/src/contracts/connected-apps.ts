/**
 * Apps that use the user's notes through the Orchestrator, and how the settings page connects them. Each connection is for
 * one graph and never answers for another.
 */

export const CHATGPT_APP = 'chatgpt';
export const CONNECTED_APPS = ['claude-desktop', 'codex', CHATGPT_APP] as const;
export type ConnectedAppId = (typeof CONNECTED_APPS)[number];

export const MAX_TUNNEL_ID_CHARS = 60;
export const MAX_TUNNEL_KEY_CHARS = 512;

/** The same form that OpenAI's tunnel program accepts. */
const TUNNEL_ID = /^tunnel_(?:[a-z0-9]{4}_)?[a-z0-9]{32}$/u;

export function isTunnelId(value: string | undefined): value is string {
  return value !== undefined && TUNNEL_ID.test(value);
}

/** Longer than any name that `serverNameFor` makes. */
export const MAX_SERVER_NAME_CHARS = 64;

/** `repair` writes the app's existing connections again, after a plugin update moved the Orchestrator. */
export type ConnectedAppAction = 'connect' | 'repair' | 'disconnect' | 'forget-key';

export type ConnectedAppRequest = {
  action: ConnectedAppAction;
  /** The graph that the button named, so a click never connects one that Logseq opened meanwhile. */
  graph?: string;
  /** The connection to end. Without it, all connections of the app end. */
  server?: string;
  /** For ChatGPT only. Without them, the saved ones count. */
  tunnelId?: string;
  tunnelKey?: string;
};

/** Why a connection got no notes. */
export type RefusalReason =
  | 'other-graph'
  /** A graph of the same name, but in the folder of another Logseq. */
  | 'other-folder'
  | 'no-graph'
  | 'graph-unavailable'
  | 'lists-pending'
  | 'busy'
  | 'failed';

export type Refusal = {
  reason: RefusalReason;
  /** The graph that was open instead. For the user's settings page; the app is not told unless it has that graph too. */
  openGraph?: string;
};

/** One graph in one app. */
export type AppConnection = {
  /** What the app calls it, such as "logseq-Demo". */
  server: string;
  /** Null for a connection from before each graph had its own. It answers nothing any more. */
  graph: string | null;
  /** It is for the graph that the Orchestrator works with now, so it answers. */
  isOpenGraph: boolean;
  /** Its settings no longer start this Orchestrator. */
  needsRepair: boolean;
  /** It was open within the last few minutes. */
  isRunning: boolean;
  /** When it last used a tool since the Orchestrator started, in milliseconds. */
  lastUsedAt?: number;
  /** Set while the app's latest tool call was refused, with its time in milliseconds. */
  lastRefusal?: Refusal & { at: number };
};

export type ConnectedAppStatus = {
  id: ConnectedAppId;
  /** The app's folder exists on this computer. Always true for ChatGPT, which is a site. */
  isInstalled: boolean;
  connections: AppConnection[];
};

export type TunnelProblem =
  | 'no-program'
  | 'no-key'
  | 'no-id'
  | 'key-refused'
  | 'no-access'
  | 'no-tunnel'
  | 'offline'
  | 'service-error'
  | 'stopped';

/** The release of OpenAI's tunnel program that Connect downloads from GitHub first. */
export type TunnelDownload = { version: string; bytes: number };

/** OpenAI's tunnel program, which the Orchestrator runs while ChatGPT is connected. The key never leaves the Orchestrator. */
export type TunnelStatus = {
  state: 'off' | 'starting' | 'connected' | 'failed';
  problem?: TunnelProblem;
  hasProgram: boolean;
  /** Missing when the program is up to date, or when OpenAI has no release for this computer. */
  download?: TunnelDownload;
  hasKey: boolean;
  /** The key is in a plain file, because the system's password store did not work. */
  isKeyUnencrypted: boolean;
  tunnelId: string | null;
};

export type ConnectedAppsReply = {
  /** The graph that a new connection is for. Null while the Orchestrator has none. */
  graph: string | null;
  apps: ConnectedAppStatus[];
  tunnel: TunnelStatus;
};
