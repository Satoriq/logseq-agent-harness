import { KRAKEN_SEARCH } from '../../../core/src/contracts/search-settings.ts';
import { ORCHESTRATOR_EVENT } from '../../../core/src/contracts/orchestrator-events.ts';
import type { OrchestratorEvent } from '../../../core/src/contracts/orchestrator-events.ts';
import { APPS_CHAT_ID } from '../../../core/src/contracts/fixed-chats.ts';
import type { Effort, PlanUsage } from '../../../core/src/contracts/provider.ts';
import { answerPanelRequest } from '../../src/chat/panel-requests/index.ts';
import type { NativeRag } from '../../src/engine/native-rag.ts';
import { LOCALITY } from '../eval-search.ts';
import { AGENT_ERROR, ANSWER_INSTRUCTIONS, CLAUDE_PROVIDER, TURN_TIMEOUT_MS } from './agent-constants.ts';
import type { AgentMode } from './agent-constants.ts';
import type { AgentQuestion } from './agent-questions.ts';
import type { AgentRead, AgentRun } from './agent-scores.ts';
import type { EvalOrchestrator } from './eval-orchestrator.ts';
import { TurnRecord } from './turn-record.ts';

export type AgentModel = { model: string; effort: Effort };
/** One question to ask once. */
export type AgentTask = { question: AgentQuestion; mode: AgentMode; attempt: number };

/** The notes that the Orchestrator's tools sent to the model in this chat. */
export async function readsOf(orchestrator: EvalOrchestrator, chatId: string): Promise<AgentRead[]> {
  const entries = await orchestrator.audit(chatId);
  return entries
    .filter(({ kind }) => kind === 'tool')
    .map(({ tool = '', sentUuids = [] }) => ({ tool, uuids: sentUuids.map((uuid) => uuid.toLowerCase()) }));
}

/** Stands in for the panel: sends each question with the notes that search finds, and answers the Orchestrator's searches. */
export class EvalPanel {
  /** The limit of the plan that is used the most. Claude reports it with a reply. */
  plan: PlanUsage | null = null;
  readonly #orchestrator: EvalOrchestrator;
  readonly #rag: NativeRag;
  readonly #stopSearches: () => void;

  constructor(orchestrator: EvalOrchestrator, rag: NativeRag) {
    this.#orchestrator = orchestrator;
    this.#rag = rag;
    const { client } = orchestrator;
    this.#stopSearches = client.subscribe(APPS_CHAT_ID, 0, {
      onState: () => undefined,
      onEvent: (event) =>
        void answerPanelRequest(event, {
          orchestrator: client,
          searchNotes: ({ query, purpose = 'requested' }) => rag.searchRefs(query, { locality: LOCALITY, purpose }),
        }),
    });
  }

  /** From 0 to 1; 0 as long as nothing is known. */
  get planUsed(): number {
    return this.plan?.used ?? 0;
  }

  async ask({ question: { id, question }, mode, attempt }: AgentTask, model: AgentModel): Promise<AgentRun> {
    const { client } = this.#orchestrator;
    const chat = await client.createChat(id);
    const turn = new TurnRecord();
    const unsubscribe = client.subscribe(chat.id, 0, {
      onState: () => undefined,
      onEvent: (event) => this.#follow(turn, event),
    });
    const deadline = setTimeout(() => {
      turn.error = AGENT_ERROR.tooLong;
      void client.cancel(chat.id);
    }, TURN_TIMEOUT_MS);

    try {
      await client.send(chat.id, {
        text: question,
        provider: CLAUDE_PROVIDER,
        ...model,
        context: {},
        options: {
          instructions: ANSWER_INSTRUCTIONS,
          ...(mode === 'kraken' ? { search: { mode, settings: KRAKEN_SEARCH } } : {}),
        },
        retrieved: await this.#rag.searchRefs(question, { locality: LOCALITY, purpose: 'automatic' }),
      });
      await turn.done;
    } catch (error) {
      // One failed question must not end the others. --continue asks it again.
      turn.error = error instanceof Error ? error.message : AGENT_ERROR.unknown;
    }

    const reads = await readsOf(this.#orchestrator, chat.id);
    clearTimeout(deadline);
    unsubscribe();
    await client.deleteChat(chat.id);
    const { reply, error, steps, writes, seconds, usage } = turn;
    return { id, mode, attempt, reply, error, steps, reads, writes, seconds, usage };
  }

  #follow(turn: TurnRecord, event: OrchestratorEvent): void {
    if (event.type === ORCHESTRATOR_EVENT.planUsage) this.plan = event.data;

    if (event.type === ORCHESTRATOR_EVENT.approvalRequest) {
      // Nothing here asks for a change, so every card is refused and counted.
      turn.writes.push(event.data.title);
      void this.#orchestrator.client.decide(event.data.id, 'reject');
    }

    turn.add(event);
  }

  close(): void {
    this.#stopSearches();
  }
}
