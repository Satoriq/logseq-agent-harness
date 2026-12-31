import { ORCHESTRATOR_EVENT } from '../../../core/src/contracts/orchestrator-events.ts';
import type { OrchestratorEvent } from '../../../core/src/contracts/orchestrator-events.ts';
import type { ApprovalView } from '../../../core/src/contracts/approval.ts';
import { APPS_CHAT_ID } from '../../../core/src/contracts/fixed-chats.ts';
import type { PlanUsage } from '../../../core/src/contracts/provider.ts';
import { answerPanelRequest } from '../../src/chat/panel-requests/index.ts';
import type { NativeRag } from '../../src/engine/native-rag.ts';
import type { SendInput } from '../../src/transport/orchestrator-client/index.ts';
import { TurnRecord } from '../agent/turn-record.ts';
import { PRACTICE_GRAPH } from './practice-constants.ts';
import type { PracticePlace } from './practice-place.ts';

/** A card as the user saw it, and what became of it. */
export type PanelCard = {
  tool: string;
  title: string;
  answer: CardDecision['answer'] | 'by itself' | 'left open';
  outcome: string;
};

/** What the user clicks, with the note that they can write next to it. "abort" also stops the whole answer. */
export type CardDecision = {
  answer: 'apply' | 'reject' | 'abort';
  note?: string | undefined;
  /** On a card about banned words: the texts that may be sent all the same. */
  accepted?: readonly string[] | undefined;
};

export type ShownCard = {
  view: ApprovalView;
  /** 0 for the first card of the chat. */
  index: number;
  /** The answer in which the card came up. */
  record: TurnRecord;
};

/** Decides about a card. Null leaves it open. */
export type OnCard = (card: ShownCard) => Promise<CardDecision | null> | CardDecision | null;

/** One message on its way. Its events can come before the Orchestrator has said which turn it is. */
class OpenTurn {
  readonly record = new TurnRecord();
  readonly #handle: (event: OrchestratorEvent) => void;
  readonly #early: OrchestratorEvent[] = [];
  #turnId: string | null = null;

  constructor(handle: (event: OrchestratorEvent) => void) {
    this.#handle = handle;
  }

  take(event: OrchestratorEvent): void {
    if (this.#turnId !== null) {
      if (event.turnId === this.#turnId) this.#handle(event);

      return;
    }

    this.#early.push(event);
  }

  /** The Orchestrator has not said yet which turn this is. */
  get isUnnamed(): boolean {
    return this.#turnId === null;
  }

  begin(turnId: string): void {
    this.#turnId = turnId;
    for (const event of this.#early.splice(0)) this.take(event);
  }
}

/** Stands in for the panel and its user: sends the messages, answers the cards, and lends Logseq's search and names. */
export class PracticePanel {
  readonly cards: PanelCard[] = [];
  /** The limit of the plan that is used the most. Claude reports it with a reply. */
  plan: PlanUsage | null = null;
  readonly #place: PracticePlace;
  readonly #rag: NativeRag | null;
  readonly #onCard: OnCard;
  readonly #cardsById = new Map<string, PanelCard>();
  readonly #answered = new Set<string>();
  readonly #turns: OpenTurn[] = [];
  #stopListening: (() => void)[] = [];

  constructor(place: PracticePlace, rag: NativeRag | null, onCard: OnCard) {
    this.#place = place;
    this.#rag = rag;
    this.#onCard = onCard;
  }

  /** Follows a chat, and the channel on which the Orchestrator asks for searches and new page names. */
  follow(chatId: string): void {
    this.close();
    const { client } = this.#place.orchestrator;
    const onState = (): void => undefined;
    this.#stopListening = [
      client.subscribe(chatId, 0, { onState, onEvent: (event) => this.#deliver(event) }),
      client.subscribe(APPS_CHAT_ID, 0, { onState, onEvent: (event) => this.#help(event) }),
    ];
  }

  #deliver(event: OrchestratorEvent): void {
    for (const turn of this.#turns) turn.take(event);

    // The Orchestrator may wait for the user before it names the turn: a found note can have a banned word in it.
    const unnamed = this.#turns.find(({ isUnnamed }) => isUnnamed);
    if (unnamed && event.type === ORCHESTRATOR_EVENT.approvalRequest) void this.#showCard(event.data, unnamed.record);
  }

  /** Sends one message. Its answer comes in little by little: `done` in the record says when it is complete. */
  async send(chatId: string, input: SendInput, onFirstStep?: () => void): Promise<TurnRecord> {
    let isFirst = true;

    const turn = new OpenTurn((event) => {
      this.#watch(event, turn.record);
      turn.record.add(event);

      if (isFirst && (event.type === ORCHESTRATOR_EVENT.toolStart || event.type === ORCHESTRATOR_EVENT.textDelta)) {
        isFirst = false;
        onFirstStep?.();
      }
    });
    this.#turns.push(turn);
    const { turnId } = await this.#place.orchestrator.client.send(chatId, input);
    turn.begin(turnId);
    return turn.record;
  }

  #watch(event: OrchestratorEvent, record: TurnRecord): void {
    if (event.type === ORCHESTRATOR_EVENT.planUsage) this.plan = event.data;
    else if (event.type === ORCHESTRATOR_EVENT.approvalRequest) void this.#showCard(event.data, record);
    else if (event.type === ORCHESTRATOR_EVENT.approvalResolved) this.#settleCard(event.data);
    else this.#help(event);
  }

  async #showCard(view: ApprovalView, record: TurnRecord): Promise<void> {
    const { id, tool, title, auto } = view;
    if (this.#cardsById.has(id)) return;

    const card: PanelCard = { tool, title, answer: auto ? 'by itself' : 'left open', outcome: '' };
    const index = this.cards.push(card) - 1;
    this.#cardsById.set(id, card);
    const decision = auto ? null : await this.#onCard({ view, index, record });
    if (!decision) return;

    card.answer = decision.answer;
    // A card can be gone by now, for example when the chat was stopped. Its outcome says so.
    const { answer, note, accepted } = decision;
    await this.#place.orchestrator.client.decide(id, answer, { note, accepted }).catch(() => undefined);
  }

  #settleCard({ id, outcome, detail }: { id: string; outcome: string; detail: string }): void {
    const card = this.#cardsById.get(id);
    if (card) card.outcome = detail === '' ? outcome : `${outcome}: ${detail}`;
  }

  /** Searches and new page names are the panel's work, because only it has the index and the editor. */
  #help(event: OrchestratorEvent): void {
    if (event.type !== ORCHESTRATOR_EVENT.notesSearch && event.type !== ORCHESTRATOR_EVENT.editorRenamePage) return;
    if (this.#answered.has(event.data.id)) return;

    this.#answered.add(event.data.id);
    const rag = this.#rag;
    // The Orchestrator has its own clock here, and the panel leaves requests from another day alone.
    answerPanelRequest(
      { ...event, ts: Date.now() },
      {
        orchestrator: this.#place.orchestrator.client,
        ...(rag
          ? {
              searchNotes: ({ query, locality, purpose = 'requested', project }) =>
                rag.searchRefs(query, { locality, purpose, project }),
            }
          : {}),
        renamePage: async (oldTitle, newTitle) => {
          await this.#place.root.run([
            ...['upsert', 'page', `--graph=${PRACTICE_GRAPH}`],
            ...[`--page=${oldTitle}`, `--rename=${newTitle}`],
          ]);
        },
      },
    );
  }

  close(): void {
    for (const stop of this.#stopListening.splice(0)) stop();
  }
}
