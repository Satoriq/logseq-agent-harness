import type { Effort } from './provider.ts';
import type { Locality } from '../policy/privacy-policy.ts';
import type { RagSource } from '../rag/rag-chunker.ts';
import type { ProjectChoice } from './projects.ts';
import type { SkillRef } from './skills.ts';
import type { AutoApprove } from './orchestrator-settings.ts';
import type { SearchChoice } from './search-settings.ts';

/**
 * Chats as the Orchestrator stores them and serves them to the panel (`GET /v1/chats/:id`). The Orchestrator's
 * chat store owns these records; the panel reads them through this one definition.
 */

export const IMAGE_MEDIA_TYPES = ['image/jpeg', 'image/png', 'image/gif', 'image/webp'] as const;
export type ImageMediaType = (typeof IMAGE_MEDIA_TYPES)[number];

/** A text file the user deliberately attached to a chat message. */
export type FileAttachment = { type: 'file'; name: string; text: string };
/** Image bytes are base64 without a data-URL prefix, so the orchestrator can validate and route them. */
export type ImageAttachment = { type: 'image'; name: string; mediaType: ImageMediaType; data: string };
export type PdfAttachment = { type: 'pdf'; name: string; data: string };
export type ChatAttachment = FileAttachment | ImageAttachment | PdfAttachment;

/** A message that nobody typed into the chat: an @ai note, or a job that may (`job`) or may not (`report`) change notes. */
export type UnattendedMode = 'worker' | 'job' | 'report';

/** A page or block intentionally attached from the panel's context picker. */
export type ContextItem = {
  source?: 'main' | 'sidebar' | 'pin';
  uuid: string;
  metadata: boolean;
  text: boolean;
};

export type MessagePart =
  | { type: 'text'; text: string }
  | ChatAttachment
  | { type: 'tool_call'; id: string; name: string; args: unknown }
  | { type: 'tool_result'; id: string; content: string; isError?: boolean };

export type MessageMeta = {
  graph?: string;
  provider?: string;
  model?: string;
  effort?: string;
  locality?: Locality;
  turnId?: string;
  stopReason?: string;
  /** UUIDs whose content went to the model in this message (filled from step 1b). */
  sentUuids?: string[];
  /** Context the user attached (UUIDs only). */
  contextUuids?: string[];
  /** Which parts of each attached page/block were requested by the user. */
  contextItems?: ContextItem[];
  /** Present when notes accompanied this turn. Empty when review withheld the citation labels. */
  ragSources?: RagSource[];
  /** Skills the user picked for this message. Their text is not kept with the chat. */
  skills?: SkillRef[];
  /** The page of the project this message was sent with. Its text is not kept with the chat. */
  project?: string;
  /** Web search was on for this message. */
  web?: boolean;
  /** A Kraken agent followed the links in the notes before this message was answered. */
  kraken?: boolean;
  /** The model that planned this message for the one that answered. */
  planner?: string;
  /** What to show for a message whose text is a prompt built for the model, such as an @ai request. */
  display?: string;
  /** Claude really answered in fast mode, which is more than asking for it. */
  fast?: boolean;
  /** Written in a session beside the chat's own, which has not seen this reply. */
  separate?: true;
  /** Came from a read-only @ai answer in your notes. */
  mode?: UnattendedMode;
};

export type StoredMessage = {
  id: string;
  role: 'user' | 'assistant';
  ts: number;
  parts: MessagePart[];
  meta?: MessageMeta;
};

export type ChatViewer = { id: string; locality: Locality };
export type MessageAudience = { locality?: Locality; provider?: string };

/** How long a chat gets before Claude or Codex summarizes it. "auto" leaves it to the model's own default. */
export const COMPACT_SIZES = ['auto', '200k', '500k', '1M'] as const;

/** For a chat without a choice. Claude Code and Codex both lower it to what a smaller model can hold. */
export const DEFAULT_COMPACT_SIZE: (typeof COMPACT_SIZES)[number] = '500k';

/** What one chat asks of its model. */
export type ChatOptions = {
  compact?: (typeof COMPACT_SIZES)[number];
  /** Added after the built-in rules, for this chat only. */
  instructions?: string;
  /** Remembered with the chat. Each message still asks for it itself. */
  web?: boolean;
  /** Paid Claude Opus chat speed or priority processing on supported Codex @ai models. */
  fast?: boolean;
  /** What the plugin settings let chats change without a card, as they stood when the message was sent. */
  auto?: AutoApprove;
  /** How this chat searches. Left out: as every chat does. */
  search?: SearchChoice;
};

export type ContinueStatus = {
  id: string;
  title: string;
  /** `warning` needs the user. `error` failed, or found a banned word. */
  state: 'running' | 'warning' | 'error' | 'finished';
  summary: string;
  limited?: boolean;
};
/** A model of the CLI provider that does not answer this chat. */
export type OtherModel = { provider: 'claude' | 'codex'; model: string; effort: Effort };

export type ContinueMode = {
  /** Checks each answer. Left out, the model that wrote the answer does. */
  checker?: OtherModel;
  /** Takes over the work on a usage limit. */
  second?: OtherModel & { shareContext: boolean };
};

/** One result the user asked for, as the completion check listed it. */
export type ChecklistItem = { text: string; isDone: boolean };

/** A Continue run, kept with its chat so that a restart of the Orchestrator does not lose a wait. */
export type SavedContinue = {
  /** The message as it was sent. Its id is the turn id. Attachments stay in the transcript only. */
  request: QueuedTurn;
  /** Requests made so far. */
  attempts: number;
  /** The provider that goes next and when, in ms. Absent while a model works. */
  wait?: { provider: string; at: number };
  /** When each limited provider may be asked again, in ms. */
  limits: Record<string, number>;
  /** By provider: a list never goes to the other one. */
  checklists: Record<string, ChecklistItem[]>;
  /** The label of the provider that worked last. */
  previous?: string;
};

/** A request waiting for the reply before it. */
export type QueuedTurn = {
  continueMode?: ContinueMode;
  /** A queued request belongs to the graph where the user submitted it. */
  graph?: string | null;
  /** Also becomes the turn id once this request starts. */
  id: string;
  queuedAt: number;
  text: string;
  /** Deliberate user files/images waiting with this request. */
  attachments?: ChatAttachment[];
  providerId: string;
  model?: string;
  effort: string;
  contextUuids: string[];
  contextItems?: ContextItem[];
  retrieved?: { uuid: string; ordinal: number }[];
  /** UUIDs of the skills picked for this message. */
  skills?: string[];
  project?: ProjectChoice;
  web?: boolean;
  planner?: string;
  options?: ChatOptions;
  mode?: UnattendedMode;
  display?: string;
};

/** What you decided about sharing this chat with one provider, in messages from the start. */
export type ChatShare = {
  /** You were asked when the chat had this many messages. */
  asked: number;
  /** The provider may see this many, whoever they were written for. */
  upTo: number;
};

/** The Codex CLI session a chat continues. */
export type CodexSession = {
  id: string;
  /** The most recent model selected for this thread. */
  model: string;
  /** Last Orchestrator turn accepted by Codex, even if it never produced a reply. */
  turnId?: string;
  /** Codex's token counts for the whole session so far. */
  usage?: Record<string, number>;
};

/** What the user decided about a website Claude opened several pages of. */
export type SiteAnswer = 'allowed' | 'blocked';

export type ChatMeta = {
  id: string;
  title: string;
  createdAt: number;
  updatedAt: number;
  provider?: string;
  model?: string;
  effort?: string;
  /** claude -p session id (`--session-id` on the first turn, `--resume` afterwards). */
  claudeSessionId?: string;
  /** Every session this chat has had, written before claude starts, so deleting the chat leaves none. */
  claudeSessions?: string[];
  codexSession?: CodexSession | undefined;
  /** Every Codex session this chat has had, so deleting the chat leaves none. */
  codexSessions?: string[];
  /** UUIDs of blocks/pages the AI created in this chat (for autoApply "own"). */
  aiCreated?: string[];
  /** Per website, for the rest of this chat. */
  webSites?: Record<string, SiteAnswer>;
  /** Scope of explicit permission to add standalone web links in this chat. */
  linkAdditionScope?: string;
  /** Per provider id. */
  shares?: Record<string, ChatShare>;
  options?: ChatOptions;
  /** The page of the project this chat belongs to. */
  project?: string | undefined;
  /** Requests that have been accepted but have not started yet. */
  queue?: QueuedTurn[];
  /** The Continue run of this chat, until it ends or the user stops it. */
  continuing?: SavedContinue | undefined;
  /** The page this chat was saved to, and how many messages are on it. */
  saved?: { page: string; upTo: number };
};

export const MEMORY_REVIEW_COMMAND = '/review-memory';
