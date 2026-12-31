import type { NotePassages } from '../../providers/note-passages.ts';
import type { ToolDef } from '../../tools/tool-contracts/index.ts';
import type { Locality } from '../../chats/chat-store/index.ts';
import type { AutoApprove } from '../../configuration/orchestrator-settings/index.ts';
import type { TurnMode } from '../../providers/provider-types.ts';
import type { ProjectAccess } from '../../../../core/src/contracts/tool.ts';
import type { ConnectedProject, ProjectConnection } from '../../projects/project-connections.ts';
import type { GraphGuardPort } from '../../tools/graph-read-tools.ts';
import type { ToolRunner } from '../../tools/tool-runner/index.ts';
import type { ClientConnection } from '../client-connections/index.ts';
import type { ConnectionGraph, RefusalOptions } from './connection-graph.ts';

export type McpSession = {
  passages?: NotePassages;
  token: string;
  pdfTools?: readonly ToolDef[];
  /** Immutable ceiling captured from the provider launch, including chat actions. */
  allowedTools?: readonly string[];
  chatActions?: {
    definitions: { name: string; description: string; inputSchema: unknown }[];
    planning: () => boolean;
    run: (name: string, args: Record<string, unknown>) => Promise<string>;
  };
  /** A subagent works with this token, alone or beside the main agent. Never expose unfiltered reads. */
  subagents?: boolean;
  chatId: string;
  turnId: string;
  locality: Locality;
  /** The provider this session's process belongs to. */
  providerId?: string;
  /** See modeAllows. */
  mode?: TurnMode;
  /** This turn's Auto-approve boxes, if not the ones in the settings. */
  auto?: AutoApprove;
};

/** What a session is opened for. The token is made here. */
export type McpSessionRequest = Omit<McpSession, 'token' | 'mode' | 'auto'> & {
  mode?: TurnMode | undefined;
  auto?: AutoApprove | undefined;
};

/** A connected app. Not tied to a chat or a turn, but to one project or to one graph. With neither it gets no notes. */
export type McpClient = {
  client: string;
  locality: 'cloud';
  project?: ConnectedProject;
  connection?: ConnectionGraph;
} & RefusalOptions;
export type McpCaller = McpSession | McpClient;
export type JsonRpcRequest = { jsonrpc: '2.0'; id?: string | number | null; method: string; params?: unknown };
export type McpReply = { status: number; body?: unknown };

/** What the endpoint needs to keep a connection inside its project. */
export type ProjectGate = {
  projectOf: (token: string) => Promise<ProjectConnection | null>;
  /** The graph Logseq shows now. */
  openGraph: () => Promise<string | null>;
  limitTo: (uuid: string) => ProjectAccess;
  /** The saved chats that an app tied to this project finds. Without it: none. */
  chatsOf?: (uuid: string) => Promise<ReadonlySet<string>>;
};

export type McpEndpointOptions = {
  runner: ToolRunner;
  /** Connected apps, read on every use so that disconnect works at once. */
  clients?: () => Promise<readonly ClientConnection[]>;
  /** Keeps a connected app's request in the graph of its connection. Without it, such an app gets no notes. */
  runOnlyIn?: GraphGuardPort['runOnlyIn'];
  /** The projects Claude Code can be connected to. */
  projects?: ProjectGate;
  /** Whether the user accepted the terms in Logseq. Until then a connected app gets nothing; without this, never. */
  termsAccepted?: () => Promise<boolean>;
  appWaitMs?: number;
  appTurnIdleMs?: number;
};

export type AppTurn = { id: string; started: number; last: number };
export type WaitingChange = { client: string; work: Promise<unknown> };
