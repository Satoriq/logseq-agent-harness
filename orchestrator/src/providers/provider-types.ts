import type { ClaudeGoal } from '../../../core/src/contracts/chat-commands.ts';
import type { UsageLimit } from './usage-limit.ts';
import type { ToolTurnMode } from '../../../core/src/contracts/tool.ts';
import type { NotePassages } from './note-passages.ts';
import type { SeparateSession } from './separate-session.ts';
import type { PromptView } from '../../../core/src/contracts/prompt-view.ts';
import type { WarningCode } from '../../../core/src/contracts/warning-codes.ts';
import type { AskLimit } from '../chats/limit-question.ts';
import type { WorkLimits } from '../../../core/src/contracts/work-limits.ts';
import type { ChatMeta, ChatOptions, Locality, StoredMessage } from '../chats/chat-store/index.ts';
import type { AutoApprove } from '../configuration/orchestrator-settings/index.ts';
import type { Effort, ModelInfo, ProviderEvent } from '../../../core/src/contracts/provider.ts';

export type { Effort, ModelInfo, PlanUsage, ProviderEvent } from '../../../core/src/contracts/provider.ts';

/** An @ai note answer or a Kraken run, rather than an interactive chat turn. */
export type TurnMode = ToolTurnMode;

export type TurnRequest = {
  /** A Continue attempt. `openWork` is what the last completion check found missing. */
  continuing?: {
    attempt: number;
    previous?: string | undefined;
    progress?: string | undefined;
    openWork?: string | undefined;
  };
  goalPass?: number;
  goalPrompt?: string;
  continuePrompt?: string;
  claudeGoal?: ClaudeGoal;
  preview?: boolean;
  capture?: (view: PromptView) => void;
  askLimit?: AskLimit;
  limits?: WorkLimits;
  contextWindowTokens?: number;
  chatId: string;
  turnId: string;
  /** Full transcript including the new user message (already filtered for this provider's locality). */
  messages: StoredMessage[];
  model: string;
  effort: Effort;
  /** The user turned web search on for this message (only for providers with webSearch). */
  web: boolean;
  mode?: TurnMode;
  options?: ChatOptions;
  /** Privacy-verified RAG context kept only in memory for this provider invocation. */
  retrievalContext?: string;
  /** Text of the skills the user picked for this message, checked like the retrieved notes. */
  skills?: string;
  /** The project of the chat, checked the same way. What it sends depends on what the session still has. */
  project?: { length: number; deliver: (turn: TurnInfo) => string };
  /** What a Kraken agent found for this message. Kept only in memory, like the retrieved notes. */
  krakenReport?: string;
  /** What a stronger model planned for this message. Kept only in memory. */
  plan?: string;
  /** Run in this session instead of the chat's own, which stays as it is. */
  separateSession?: SeparateSession;
  signal: AbortSignal;
  emit: (event: ProviderEvent) => void;
};

/** Who a prompt or a context block is being put together for. */
export type TurnInfo = {
  passages?: NotePassages;
  preview?: boolean;
  attachedChars?: number;
  cliMemoryWords?: number;
  memoryChars?: number;
  notice?: (message: string, code?: WarningCode) => void;
  chatId: string;
  turnId: string;
  locality: Locality;
  /** The recipient that received the attached page context; context versions never cross it. */
  providerId?: string;
  /**
   * The recipient still holds the pages attached earlier in this chat (a resumed Claude or Codex session),
   * so an unchanged page need not be sent again. Everyone else re-reads only the typed messages
   * and must get every attached page each time.
   */
  keepsContext?: boolean;
  /** It works in a session beside the chat's own, as Continue's second provider does. */
  isSeparate?: boolean;
  /** The chat belongs to a project, so the prompt explains projects. */
  hasProject?: boolean;
  mode?: TurnMode;
  auto?: AutoApprove;
};

export type TurnResult = {
  usageLimit?: UsageLimit;
  stopReason: 'end' | 'cancelled' | 'error';
  usage?: Record<string, number>;
  error?: string;
  /** It ran in fast mode. */
  fast?: boolean;
};

export type FilterLaunch = { model: string; effort: Effort; systemPrompt: string };

export type ConsultRequest = {
  filter?: true;
  effort?: Effort;
  systemPrompt?: string;
  limits?: WorkLimits;
  notice?: (message: string) => void;
  model: string;
  question: string;
  signal?: AbortSignal;
};

/** `reason`: what the user can do about a refusal, when the provider knows. */
export type SteerResult = { ok: boolean; reason?: string };

export interface Provider {
  readonly id: string;
  readonly label: string;
  /** 'cloud' means content leaves the Mac. Drives the privacy filter and consent cards. */
  readonly locality: Locality;
  /** A paid API-key provider. Its turn gets the configurable accidental-loop safety deadline. */
  readonly api?: true;
  /** Can search the web when the user asks for it (per message). */
  readonly webSearch?: boolean;
  /** Accepts an image attached by the user, rather than only its filename. */
  readonly imageInput?: boolean;
  readonly pdfInput?: boolean;
  /** Last discovery failure, when the model list may be incomplete. */
  readonly executablePath?: string;
  readonly catalogError?: string | undefined;
  models(): Promise<ModelInfo[]>;
  /** Prepare an empty, one-shot @ai session only while this provider is selected. */
  prepareWorker?(choice?: { model: string; effort: Effort }): Promise<void>;
  /** Prepare a spare for Filter, separate from @ai. Passing no choice releases it. */
  prepareFilter?(choice?: FilterLaunch): Promise<void>;
  closeWorker?(): void;
  preview?(request: TurnRequest): Promise<PromptView>;
  steer?(chatId: string, turnId: string, text: string): Promise<SteerResult>;
  runTurn(turnRequest: TurnRequest): Promise<TurnResult>;
  /**
   * The chat's next turn starts a new session with the conversation as this provider may see it now. The
   * old session lacks what you shared since, or still follows a project that the chat has left.
   */
  renewSession?(chatId: string): Promise<void>;
  /** One question and one answer: no chat, no notes, no tools. */
  complete?(request: ConsultRequest): Promise<string>;
  consult?(consultRequest: ConsultRequest): Promise<string>;
  /** Removes what this provider keeps on disk, apart from what it still needs. */
  forget?(retainedChatMetadata: ChatMeta[]): Promise<void>;
  /**
   * Summarizes the earlier part of a chat inside the provider's own session, so later turns have
   * room. Claude and Codex can compact an existing session on request.
   */
  compact?(compactRequest: CompactRequest): Promise<CompactResult>;
}

export type CompactRequest = { chatId: string; model: string; signal: AbortSignal };
/** Context size before and after, as the provider reports it; absent when it doesn't say. */
export type CompactResult = { preTokens?: number; postTokens?: number };
