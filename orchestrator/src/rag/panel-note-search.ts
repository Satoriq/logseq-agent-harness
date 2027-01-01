import { NO_VISIBLE_NOTES } from './note-sources-constants.ts';
import { scopedQuestion } from '../../../core/src/tools/search-scope.ts';
import { searchedPlace } from '../../../core/src/tools/graph-read-request.ts';
import { objectInput } from '../../../core/src/tools/input-schema.ts';
import { ORCHESTRATOR_EVENT } from '../../../core/src/contracts/orchestrator-events.ts';
import type { FoundLimits } from '../../../core/src/contracts/search-settings.ts';
import type { OrchestratorEventEmitter, NoteSearchPurpose } from '../../../core/src/contracts/orchestrator-events.ts';
import { omitUndefined } from '../../../core/src/shared/objects.ts';
import { randomUUID } from 'node:crypto';
import { argString, ToolInputError } from '../tools/tool-contracts/index.ts';
import type { ToolContext, ToolDef } from '../tools/tool-contracts/index.ts';
import type { NoteRef, NoteSources } from './note-sources.ts';
import { chatsOfProject, findsPastChats } from '../../../core/src/tools/past-chat-access.ts';
import { MAX_ERROR_TEXT_CHARS, MAX_QUOTED_TEXT_CHARS } from '../../../core/src/shared/text-limits.ts';
import { displayText } from '../../../core/src/shared/text-format.ts';

/** The panel embeds the query and searches its index; a cold model load can take a while. */
const LEXICAL_TIMEOUT_MS = 1500;
const DEFAULT_TIMEOUT_MS = 45_000;
const MAX_QUERY_CHARACTERS = 2_000;

type Pending = {
  lexical: boolean;
  resolve: (refs: NoteRef[]) => void;
  reject: (error: Error) => void;
  timer: NodeJS.Timeout;
};

/** Where a request goes: a panel chat's event stream, or the Connected apps channel. */
export type PanelChannel = {
  chatId: string;
  emit: OrchestratorEventEmitter;
  app?: boolean;
};

export type PanelNoteSearchOptions = {
  /** True while a panel shows this chat or follows Connected apps (it can answer, as it can show cards). */
  panelWatching: (chatId: string) => boolean;
  /** The Logseq graph the Orchestrator reads now. The panel answers only for the same graph. */
  graph: () => string | null;
  /** The Connected apps channel, which the plugin follows whenever Logseq runs, panel open or not. */
  apps?: PanelChannel;
  timeoutMs?: number;
  policyDigest?: () => Promise<string>;
};

export type NoteSearchRequest = {
  lexical?: { offset: number; limit: number; include: string[] };
  skipLexical?: boolean;
  query: string;
  locality: 'local' | 'cloud';
  purpose?: NoteSearchPurpose;
  project?: string | undefined;
  /** Look for saved chats too. */
  pastChats?: boolean;
  /** The block that starts the saved copy of the asking chat, which is left out. */
  askingChat?: string | undefined;
  /** The only saved chats to look for, by the block each starts with. Without it: all of them. */
  projectChats?: string[] | undefined;
  /** The chat's own numbers. Left out, the panel finds as much as for every search. */
  limits?:
    | Pick<
        FoundLimits,
        'notes' | 'pictures' | 'hybridWords' | 'hybridVectors' | 'rrf' | 'rrfLimit' | 'gemmaCutoff' | 'bm25Cutoff'
      >
    | undefined;
};

/**
 * Semantic note search has one index: the panel's browser index. When a
 * Orchestrator model calls `search_knowledge`, this asks the Logseq plugin to
 * search, through the Connected apps channel it follows whenever Logseq runs
 * (so a chat shown in the Logseq AI app, which has no index, is answered too;
 * without that channel, through the chat's own event stream); the plugin answers
 * with block refs only (POST /v1/note-search/:id). The Orchestrator then re-reads
 * those blocks through the model's privacy view (NoteSources), so the panel
 * never decides what a model may read. A Logseq window that shows another
 * graph stays silent, so a second window can't answer for the wrong graph.
 */
export class PanelNoteSearch {
  readonly #options: PanelNoteSearchOptions;
  readonly #pending = new Map<string, Pending>();

  constructor(options: PanelNoteSearchOptions) {
    this.#options = options;
  }

  async request(channel: PanelChannel, request: NoteSearchRequest, signal?: AbortSignal): Promise<NoteRef[]> {
    if (!this.#options.panelWatching(channel.chatId)) {
      throw new ToolInputError(
        channel.app
          ? "Search by meaning needs Logseq open with the Logseq AI plugin, and it isn't connected to the Orchestrator right now. Use the other search tools."
          : 'Note search runs in the Logseq AI panel, and no panel is showing this chat right now. Use the other search tools.',
      );
    }

    const graph = this.#options.graph();
    if (!graph) throw new ToolInputError('No Logseq graph is open.');

    const { query, locality } = request;
    const policyDigest = request.skipLexical ? undefined : await this.#options.policyDigest?.();
    const id = randomUUID();
    const done = new Promise<NoteRef[]>((resolve, reject) => {
      const timer = setTimeout(
        () => {
          this.#pending.delete(id);
          reject(
            new ToolInputError(
              "Logseq's note search did not answer in time (Logseq may show a different graph than the Orchestrator reads). Use the other search tools.",
            ),
          );
        },
        this.#options.timeoutMs ?? (request.lexical ? LEXICAL_TIMEOUT_MS : DEFAULT_TIMEOUT_MS),
      );
      timer.unref();
      this.#pending.set(id, { resolve, reject, timer, lexical: !!request.lexical });
    });

    const onAbort = (): void => {
      this.#settle(id, new Error('cancelled'));
    };

    signal?.addEventListener('abort', onAbort, { once: true });
    channel.emit(ORCHESTRATOR_EVENT.notesSearch, {
      ...{ id, query, locality, graph },
      ...askedFor(request),
      ...omitUndefined({ lexical: request.lexical, policyDigest }),
    });

    try {
      return await done;
    } finally {
      signal?.removeEventListener('abort', onAbort);
    }
  }

  /**
   * Asks Logseq's note index through the Connected apps channel. The Logseq AI app has no index
   * of its own, so its chats search here: the plugin answers whether or not its panel is open.
   */
  searchInLogseq(request: NoteSearchRequest, signal?: AbortSignal): Promise<NoteRef[]> {
    const { apps } = this.#options;
    if (!apps) return Promise.reject(new ToolInputError('Note search is not available here.'));

    return this.request(apps, request, signal);
  }

  /** The panel's answer: refs, or why it could not search. False when nothing waits for this id. */
  complete(id: string, result: { refs: NoteRef[]; lexical?: boolean } | { error: string }): boolean {
    if ('error' in result) return this.#settle(id, new ToolInputError(result.error.slice(0, MAX_ERROR_TEXT_CHARS)));

    const compatible = this.#pending.get(id)?.lexical === !!result.lexical;
    return this.#settle(id, compatible ? result.refs : []);
  }

  #settle(id: string, outcome: NoteRef[] | Error): boolean {
    const pending = this.#pending.get(id);
    if (!pending) return false;

    this.#pending.delete(id);
    clearTimeout(pending.timer);
    if (outcome instanceof Error) pending.reject(outcome);
    else pending.resolve(outcome);

    return true;
  }
}

/** What only some searches have. The panel searches as always for what is missing. */
function askedFor({ purpose, project, pastChats, askingChat, projectChats, limits }: NoteSearchRequest) {
  return omitUndefined({
    purpose: purpose === 'automatic' ? purpose : undefined,
    pastChats: pastChats === true ? pastChats : undefined,
    ...{ project, askingChat, projectChats },
    ...(limits
      ? {
          notes: limits.notes,
          pictures: limits.pictures,
          hybridWords: limits.hybridWords,
          hybridVectors: limits.hybridVectors,
          bm25Cutoff: limits.bm25Cutoff ?? undefined,
          gemmaCutoff: limits.gemmaCutoff ?? undefined,
          rrf: limits.rrf,
          rrfLimit: limits.rrfLimit,
        }
      : {}),
  });
}

async function searchRequest(query: string, context: ToolContext, sources: NoteSources): Promise<NoteSearchRequest> {
  const chats = await chatsOfProject(context);
  return {
    query: scopedQuestion(query, context.searchScope),
    skipLexical: !!context.project || (!!context.client && context.readsLikeChat !== true),
    locality: context.locality,
    project: context.project?.uuid,
    pastChats: findsPastChats(context),
    askingChat: await sources.ownChat(context),
    projectChats: chats && [...chats],
    limits: context.searchLimits,
  };
}

/**
 * Claude's (and the other Orchestrator models') semantic search, backed by the panel's index.
 * With `apps`, connected apps (Claude Desktop, Codex) get it too, through that channel.
 */
export function searchKnowledgeTool(search: PanelNoteSearch, sources: NoteSources, apps?: PanelChannel): ToolDef {
  return {
    name: 'search_knowledge',
    kind: 'read',
    // Not in @ai turns: they run with nobody watching, so nothing answers in time.
    chatOnly: true,
    ...(apps ? { apps: true } : {}),
    description:
      'Find notes by meaning and matching words, including paraphrases and translations. For exact words, ' +
      'use search_blocks too. Each result has its path, the lines next to it and its id. It needs ' +
      'Logseq open.',
    inputSchema: objectInput(
      {
        query: {
          type: 'string',
          description: 'A short question or topic that is clear on its own, with the names that matter',
        },
      },
      ['query'],
    ),
    label: (args) => `searching your notes for "${displayText(args.query).slice(0, MAX_QUOTED_TEXT_CHARS)}"`,
    run: async (args, toolContext) => {
      const query = argString(args, 'query', { required: true, max: MAX_QUERY_CHARACTERS }).trim();
      if (query === '') throw new ToolInputError('"query" is empty');

      const { chatId, emit } = toolContext;
      const chatChannel = chatId && emit ? { chatId, emit } : undefined;
      // A chat's search goes to the plugin too when it can: the Logseq AI app showing the chat has no index.
      const channel = toolContext.client ? apps : (apps ?? chatChannel);
      if (!channel) throw new ToolInputError('Note search runs only in Logseq AI panel chats and connected apps.');

      const request = await searchRequest(query, toolContext, sources);
      const refs = await search.request(channel, request, toolContext.signal);
      const found = await sources.render(
        refs,
        toolContext,
        toolContext.client ? undefined : { query, review: toolContext.reviewSearch },
      );

      if (found.text === '') {
        return {
          text: `${NO_VISIBLE_NOTES}${searchedPlace(toolContext)}`,
          sentUuids: [],
          hiddenCount: 0,
        };
      }

      return { text: found.text, sentUuids: found.sentUuids, hiddenCount: 0 };
    },
  };
}
