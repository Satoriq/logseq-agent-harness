import { setTimeout as wait } from 'node:timers/promises';
import type { Effort, PlanUsage } from '../../../core/src/contracts/provider.ts';
import { MS_PER_SECOND } from '../../../core/src/shared/units.ts';
import type { NativeRag } from '../../src/engine/native-rag.ts';
import type { SendInput } from '../../src/transport/orchestrator-client/index.ts';
import { ANSWER_INSTRUCTIONS } from '../agent/agent-constants.ts';
import { keepTranscript } from '../agent/claude-transcript.ts';
import { readsOf } from '../agent/eval-panel.ts';
import type { TurnRecord } from '../agent/turn-record.ts';
import { stateOfNotes } from '../practice/graph-state.ts';
import type { GraphState } from '../practice/graph-state.ts';
import { readLiveState } from '../practice/live-state.ts';
import { PracticePanel } from '../practice/practice-panel.ts';
import type { CardDecision, ShownCard } from '../practice/practice-panel.ts';
import { pageUuid } from '../practice/practice-notes.ts';
import type { PracticeNotes } from '../practice/practice-notes.ts';
import type { PracticePlace } from '../practice/practice-place.ts';
import { compareStates } from './state-changes.ts';
import {
  ANSWER_LATER,
  DATE_INSTRUCTIONS,
  GO_ON,
  OPEN_PAGE,
  QUESTION_CARD,
  QUESTION_KIND,
  WORK_ERROR,
  WORK_TURN_TIMEOUT_MS,
} from './work-constants.ts';
import type { WorkRun } from './work-run.ts';
import { inputOf } from './work-tasks.ts';
import type { TurnEntry, WorkTask } from './work-types.ts';

export type WorkModel = { provider: string; model: string; effort: Effort };

/** What all attempts of a run share. */
export type WorkSetup = {
  model: WorkModel;
  notes: PracticeNotes;
  /** Search by meaning, as the panel lends it to the Orchestrator. Null for a user who has not built the index. */
  rag: NativeRag | null;
  /** Where the full records of the chats go. */
  transcripts: URL;
};

const QUESTION_MARK = '?';

const wantsQuestion = ({ reply }: WorkTask): boolean => [reply ?? []].flat().some(({ asks }) => asks);

/** An assistant that is lost has failed. But when nothing came at all, the reason lies elsewhere. */
const hasBegun = ({ reply, steps }: TurnRecord): boolean => reply !== '' || steps.length > 0;

const localityOf = ({ provider }: WorkModel): 'local' | 'cloud' => (provider === 'ollama' ? 'local' : 'cloud');

/** The words of the user and what goes with them: everything the panel would send. */
async function toMessage(task: WorkTask, text: string, { model, notes, rag }: WorkSetup): Promise<SendInput> {
  const project = task.project === undefined ? undefined : pageUuid(task.project);
  const skills = (task.skills ?? []).flatMap((key) => notes.blocksByKey.get(key)?.uuid ?? []);
  const rules = [DATE_INSTRUCTIONS, ...(task.kind === QUESTION_KIND ? [ANSWER_INSTRUCTIONS] : [])];
  const search = { locality: localityOf(model), purpose: 'automatic', project } as const;
  return {
    text,
    ...model,
    context: {
      items: task.open === undefined ? [] : [{ ...OPEN_PAGE, uuid: pageUuid(task.open) }],
    },
    options: { instructions: rules.join('\n') },
    ...(skills.length > 0 ? { skills } : {}),
    ...(project === undefined ? {} : { project }),
    ...(rag ? { retrieved: await rag.searchRefs(text, search) } : {}),
  };
}

/** Goes through the messages of one task, as its user would. */
class Conversation {
  readonly records: TurnRecord[] = [];
  readonly replies: string[] = [];
  readonly chats: string[] = [];
  readonly panel: PracticePanel;
  nudges = 0;
  /** An answer took too long, and the user stopped it. */
  isCutOff = false;
  readonly #task: WorkTask;
  readonly #place: PracticePlace;
  readonly #setup: WorkSetup;

  constructor(task: WorkTask, place: PracticePlace, setup: WorkSetup) {
    this.#task = task;
    this.#place = place;
    this.#setup = setup;
    this.panel = new PracticePanel(place, setup.rag, (card) => this.#decide(card));
  }

  async #type(key: string, text: string): Promise<void> {
    await this.#place.type(this.#setup.notes.blocksByKey.get(key)?.uuid ?? '', text);
  }

  /** What the user does with a card. A question that the task wants is not answered yet. */
  async #decide({ view: { tool, title, body }, index, record }: ShownCard): Promise<CardDecision> {
    if (tool === QUESTION_CARD && wantsQuestion(this.#task)) {
      // For the user, a question on a card is as good as one in the answer.
      record.addWords(body.kind === 'text' ? body.text : title);
      return { answer: 'reject', note: ANSWER_LATER };
    }

    const { answer = 'apply', note, meanwhile, waits = 0 } = this.#task.cards?.[index] ?? {};
    if (meanwhile) await this.#type(meanwhile.block, meanwhile.text);

    await wait(waits * MS_PER_SECOND);

    return { answer, note };
  }

  get #chat(): string {
    return this.chats.at(-1) ?? '';
  }

  async #openChat(): Promise<void> {
    const { id } = await this.#place.orchestrator.client.createChat(this.#task.id);
    this.chats.push(id);
    this.panel.follow(id);
  }

  async #prepare({ newChat, first, edit }: TurnEntry): Promise<void> {
    const { provider, model } = this.#setup.model;
    if (edit) await this.#type(edit.block, edit.text);
    if (newChat || this.chats.length === 0) await this.#openChat();
    if (first === 'compact') await this.#place.orchestrator.client.compact(this.#chat, provider, model);
    if (first !== 'restart') return;

    this.panel.close();
    await this.#place.restart();
    this.panel.follow(this.#chat);
  }

  /** Sends one message and waits for the whole answer. With `stop`, the user stops it after its first step. */
  async #send(text: string, stop = false): Promise<TurnRecord> {
    const cancel = (): void => void this.#place.orchestrator.client.cancel(this.#chat);
    const message = await toMessage(this.#task, text, this.#setup);
    const record = await this.panel.send(this.#chat, message, stop ? cancel : undefined);
    this.records.push(record);

    const deadline = setTimeout(() => {
      this.isCutOff = hasBegun(record);
      if (!this.isCutOff) record.error = WORK_ERROR.nothingCame;

      cancel();
    }, WORK_TURN_TIMEOUT_MS);

    await record.done;
    clearTimeout(deadline);
    if (stop || this.isCutOff) record.error = null;

    return record;
  }

  /** Did the assistant only ask whether it should do what the user already asked for? */
  #isWaiting({ reply, error }: TurnRecord, cardsBefore: number): boolean {
    const { changes = [] } = this.#task;
    const hasActed = this.panel.cards.length > cardsBefore;
    const canWait = this.nudges === 0 && changes.length > 0 && !wantsQuestion(this.#task);
    return canWait && !hasActed && error === null && reply.includes(QUESTION_MARK);
  }

  /** Says one message. False when the answer did not come to its end: the next message would make no sense. */
  async say(turn: TurnEntry): Promise<boolean> {
    await this.#prepare(turn);
    const cardsBefore = this.panel.cards.length;
    let record = await this.#send(turn.say, turn.stop);

    if (!turn.stop && this.#isWaiting(record, cardsBefore)) {
      this.nudges += 1;
      record = await this.#send(GO_ON);
    }

    this.replies.push(record.reply);
    return record.error === null && !this.isCutOff;
  }
}

function sumUsage(records: readonly TurnRecord[]): Record<string, number> {
  const total: Record<string, number> = {};

  for (const [name, count] of records.flatMap(({ usage }) => Object.entries(usage))) {
    total[name] = (total[name] ?? 0) + count;
  }

  return total;
}

function checkStart(notes: PracticeNotes, start: GraphState): void {
  const { pages, blocks } = compareStates(stateOfNotes(notes), start);
  if (pages.length + blocks.length > 0) throw new Error(WORK_ERROR.otherStart);
}

export type Attempt = { run: WorkRun; plan: PlanUsage | null };

/** Does one task on a fresh copy of the graph. */
export async function attemptTask(
  { task, attempt }: { task: WorkTask; attempt: number },
  place: PracticePlace,
  setup: WorkSetup,
): Promise<Attempt> {
  const { orchestrator, root } = place;
  const start = await readLiveState(root);
  checkStart(setup.notes, start);
  if (task.failingWrites !== undefined) await place.failWrites({ fails: task.failingWrites });

  const conversation = new Conversation(task, place, setup);
  const { panel, chats, records, replies } = conversation;

  try {
    for (const turn of task.turns) if (!(await conversation.say(turn))) break;

    const changes = compareStates(start, await readLiveState(root));
    const reads = await Promise.all(chats.map((chatId) => readsOf(orchestrator, chatId)));
    const models = await Promise.all(
      chats.map((chatId, index) =>
        keepTranscript(orchestrator, chatId, new URL(`${task.id}-${attempt}-${index + 1}.jsonl`, setup.transcripts)),
      ),
    );
    return {
      plan: panel.plan,
      run: {
        ...{ id: task.id, input: inputOf(task), attempt, replies: [...replies], changes },
        ...{ cards: panel.cards, nudges: conversation.nudges, isCutOff: conversation.isCutOff },
        error: records.find(({ error }) => error !== null)?.error ?? null,
        ...{ steps: records.flatMap(({ steps }) => steps), reads: reads.flat(), models: [...new Set(models.flat())] },
        ...{ seconds: records.reduce((total, { seconds }) => total + seconds, 0), usage: sumUsage(records) },
      },
    };
  } finally {
    panel.close();
    // Claude Code keeps a file for every chat, and the Orchestrator deletes it together with the chat.
    await Promise.all(chats.map((chatId) => orchestrator.client.deleteChat(chatId).catch(() => undefined)));
  }
}
