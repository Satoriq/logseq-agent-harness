import { PIN_LIMIT } from '../../../core/src/contracts/pinned-answers.ts';
import type { PinAction, PinFlag, PinnedAnswer } from '../../../core/src/contracts/pinned-answers.ts';
import type { StoredMessage } from '../../../core/src/contracts/chat-records.ts';
import { answerSentences } from '../../../core/src/pinned/answer-sentences.ts';
import { truncate } from '../../../core/src/shared/text-format.ts';
import { HOURS_PER_DAY, MINUTES_PER_HOUR, MS_PER_MINUTE } from '../../../core/src/shared/units.ts';
import type { ChatStore } from '../chats/chat-store/index.ts';
import type { NoteDeps } from '../investigations/note-list.ts';
import type { BackgroundModel, BackgroundQuestions } from '../providers/background-questions.ts';
import type { NoteRef, NoteSources } from '../rag/note-sources.ts';
import type { PanelNoteSearch } from '../rag/panel-note-search.ts';
import { ToolInputError } from '../tools/tool-contracts/index.ts';
import { readableSentences, readEvidence, sourceFlags } from './pin-evidence.ts';
import type { Evidence } from './pin-evidence.ts';
import { parseFindings, PIN_PROMPT, pinText } from './pin-prompt.ts';
import { newPinId } from './pin-store.ts';
import type { PinStore, StoredPin } from './pin-store.ts';

const MS_PER_DAY = HOURS_PER_DAY * MINUTES_PER_HOUR * MS_PER_MINUTE;
/** The question, and the sentences that rest on notes. */
const MAX_SEARCHES = 6;
const MAX_NEW_NOTES = 12;

export const PIN_ERROR = {
  unknown: 'This pinned answer is not known any more.',
  noReply: 'This reply is not saved with the chat, so it cannot be pinned.',
  noSentences: 'There is nothing to watch in this reply.',
  noGraph: 'Open a graph in Logseq first.',
  tooMany: `You have ${PIN_LIMIT.pins} pinned answers already. Unpin one first.`,
  noSearch: 'New notes can be compared only while Logseq is open with the Logseq AI plugin and its note index.',
  otherGraph: 'This answer belongs to another graph. Open that graph in Logseq first.',
} as const;

export type PinnedAnswersDeps = Pick<NoteDeps, 'reader' | 'policy' | 'ensureGraph'> & {
  store: PinStore;
  chats: Pick<ChatStore, 'messages'>;
  questions: BackgroundQuestions;
  search: Pick<PanelNoteSearch, 'searchInLogseq'>;
  notes: Pick<NoteSources, 'render'>;
  graph: () => string | null;
  now?: () => number;
};

type Work = { pin: StoredPin; evidence: Evidence; model: BackgroundModel; signal: AbortSignal };

function textOf({ parts, meta }: StoredMessage): string {
  return meta?.display ?? parts.flatMap((part) => (part.type === 'text' ? [part.text] : [])).join('\n');
}

/**
 * Answers the user pinned. A changed or deleted source is noticed without a model. New and changed notes that are
 * close to the answer are compared with it by the model that wrote it.
 */
export class PinnedAnswers {
  readonly #dependencies: PinnedAnswersDeps;
  readonly #now: () => number;
  readonly #problems = new Map<string, string>();
  #checking: { id: string; controller: AbortController; settled: Promise<void> } | null = null;
  readonly #waiting: string[] = [];

  constructor(dependencies: PinnedAnswersDeps) {
    this.#dependencies = dependencies;
    this.#now = dependencies.now ?? Date.now;
  }

  get isBusy(): boolean {
    return this.#checking !== null;
  }

  /** Those of the open graph, each with what is wrong with it now. No model is asked. */
  async list(): Promise<PinnedAnswer[]> {
    const { store, reader, ensureGraph, graph } = this.#dependencies;
    await ensureGraph();
    const pins = (await store.all()).filter((pin) => pin.graph === graph());
    const evidence = await readEvidence(reader, pins.flatMap(sourcesOf));
    return pins.map((pin) => this.#view(pin, evidence));
  }

  async pin(chatId: string, messageId: string): Promise<void> {
    const { store, reader, ensureGraph, graph, chats } = this.#dependencies;
    await ensureGraph();
    const graphName = graph();
    if (graphName === null) throw new ToolInputError(PIN_ERROR.noGraph);

    const pins = await store.all();
    if (pins.some((pin) => pin.messageId === messageId && pin.chatId === chatId)) return;
    if (pins.length >= PIN_LIMIT.pins) throw new ToolInputError(PIN_ERROR.tooMany);

    const { provider, model, question, sentences } = readReply(await chats.messages(chatId), messageId, graphName);
    const evidence = await readEvidence(
      reader,
      sentences.flatMap(({ sources }) => sources),
    );
    await store.save({
      ...{ version: 1, id: newPinId(), graph: graphName, chatId, messageId, provider, model },
      question,
      sentences: sentences.map(({ text, sources }) => ({
        text,
        sources: sources.map((uuid) => ({ uuid, fingerprint: evidence.get(uuid)?.fingerprint ?? null })),
        found: [],
      })),
      ...{ pinnedAt: this.#now(), checkedAt: null, isDaily: true, seen: {} },
    });
  }

  async act(id: string, action: PinAction): Promise<void> {
    const pin = await this.#require(id);
    if (action === 'check') return this.#enqueue([pin.id]);
    if (action === 'remove') return this.#remove(pin.id);
    if (action === 'accept') return this.#accept(pin);

    await this.#dependencies.store.save({ ...pin, isDaily: action === 'daily' });
  }

  /** Called every now and then. Compares each answer with new notes at most once a day. */
  async runDaily(): Promise<void> {
    const graph = this.#dependencies.graph();
    const pins = await this.#dependencies.store.all();
    const due = pins.filter(
      (pin) => pin.graph === graph && pin.isDaily && this.#now() - (pin.checkedAt ?? 0) >= MS_PER_DAY,
    );
    this.#enqueue(due.map(({ id }) => id));
  }

  async stop(): Promise<void> {
    this.#waiting.length = 0;
    this.#checking?.controller.abort();
    await this.#checking?.settled;
  }

  /** The answers of a deleted chat go with it. */
  async forgetChat(chatId: string): Promise<void> {
    const pins = await this.#dependencies.store.all();
    for (const pin of pins) if (pin.chatId === chatId) await this.#remove(pin.id);
  }

  /** What was written from a note that the user forgets is forgotten too. */
  async forgetNotes(uuids: readonly string[]): Promise<void> {
    const forgotten = new Set(uuids);
    const { store } = this.#dependencies;
    const isAbout = ({ sources, found }: StoredPin['sentences'][number]): boolean =>
      sources.some(({ uuid }) => forgotten.has(uuid)) || found.some(({ note }) => forgotten.has(note));

    for (const pin of await store.all()) {
      const kept = pin.sentences.filter((sentence) => !isAbout(sentence));
      if (kept.length === pin.sentences.length) continue;
      if (kept.length === 0) await this.#remove(pin.id);
      else await store.save({ ...pin, sentences: kept });
    }
  }

  async #require(id: string): Promise<StoredPin> {
    const pin = await this.#dependencies.store.get(id);
    if (!pin) throw new ToolInputError(PIN_ERROR.unknown);
    if (pin.graph !== this.#dependencies.graph()) throw new ToolInputError(PIN_ERROR.otherGraph);

    return pin;
  }

  async #remove(id: string): Promise<void> {
    const running = this.#checking;

    if (running?.id === id) {
      running.controller.abort();
      await running.settled;
    }

    this.#problems.delete(id);
    await this.#dependencies.store.remove(id);
  }

  /** The user read the flags and the answer is right as it stands. */
  async #accept(pin: StoredPin): Promise<void> {
    const evidence = await readEvidence(this.#dependencies.reader, sourcesOf(pin));
    const sentences = pin.sentences.map((sentence) => ({
      ...sentence,
      found: [],
      // A deleted source can't be compared any more, so it is dropped.
      sources: sentence.sources.flatMap(({ uuid }) => {
        const now = evidence.get(uuid);
        return now ? [{ uuid, fingerprint: now.fingerprint }] : [];
      }),
    }));
    await this.#dependencies.store.save({ ...pin, sentences });
  }

  #view(pin: StoredPin, evidence: Evidence): PinnedAnswer {
    const { id, chatId, question, pinnedAt, checkedAt, isDaily, model } = pin;
    const problem = this.#problems.get(id);
    return {
      ...{ id, chatId, question, pinnedAt, checkedAt, isDaily, model },
      isChecking: this.#checking?.id === id || this.#waiting.includes(id),
      ...(problem === undefined ? {} : { problem }),
      sentences: pin.sentences.map((sentence) => ({
        text: sentence.text,
        sources: sentence.sources.map(({ uuid }) => uuid),
        flags: [...sourceFlags(sentence, evidence), ...sentence.found],
      })),
    };
  }

  #enqueue(ids: readonly string[]): void {
    for (const id of ids) if (!this.#waiting.includes(id) && this.#checking?.id !== id) this.#waiting.push(id);

    this.#startNext();
  }

  #startNext(): void {
    if (this.#checking) return;

    const id = this.#waiting.shift();
    if (id === undefined) return;

    const controller = new AbortController();
    this.#problems.delete(id);
    const settled = this.#check(id, controller.signal)
      .catch((error: unknown) => {
        if (!controller.signal.aborted) this.#problems.set(id, (error as Error).message);
      })
      .finally(() => {
        this.#checking = null;
        this.#startNext();
      });
    this.#checking = { id, controller, settled };
  }

  async #check(id: string, signal: AbortSignal): Promise<void> {
    const { store, reader, ensureGraph, questions } = this.#dependencies;
    await ensureGraph();
    const pin = await this.#require(id);
    // Also when it fails, so that a missing model is not asked for again every hour.
    await store.save({ ...pin, checkedAt: this.#now() });
    const model = await questions.model({ provider: pin.provider, model: pin.model });
    const evidence = await readEvidence(reader, sourcesOf(pin));
    const { found, seen } = await this.#compare({ pin, evidence, model, signal });
    signal.throwIfAborted();
    // The user can have changed it meanwhile.
    const latest = await store.get(id);
    if (!latest) return;

    await store.save({
      ...latest,
      seen: { ...latest.seen, ...seen },
      sentences: latest.sentences.map((sentence, index) => ({
        ...sentence,
        found: [...sentence.found, ...(found.get(index) ?? [])],
      })),
    });
  }

  /** Flags by the place of the sentence, and the notes that were compared. */
  async #compare(work: Work): Promise<{ found: Map<number, PinFlag[]>; seen: Record<string, string> }> {
    const { pin, model, signal } = work;
    const { locality } = model.provider;
    const readable = readableSentences(this.#dependencies, { ...work, sentences: pin.sentences, locality });
    if (readable.length === 0) return { found: new Map(), seen: {} };

    const fresh = await this.#newNotes(
      work,
      readable.map(({ sentence }) => sentence.text),
    );
    const { text, sources, sentUuids } = await this.#dependencies.notes.render(fresh.refs, { locality, signal });
    if (sources.length === 0) return { found: new Map(), seen: {} };

    const asked = { question: pin.question, sentences: readable.map(({ sentence }) => sentence.text), notes: text };
    const findings = await this.#dependencies.questions.ask({
      ...{ model, about: { id: pin.id, step: pin.id }, systemPrompt: PIN_PROMPT, text: pinText(asked), signal },
      sentUuids: [...sentUuids, ...readable.flatMap(({ sentence }) => sentence.sources.map(({ uuid }) => uuid))],
      parse: (reply) => parseFindings(reply, asked, sources.length),
    });
    const found = new Map<number, PinFlag[]>();

    for (const { sentence, note, kind, why } of findings) {
      const index = readable[sentence - 1]?.index;
      const uuid = sources[note - 1]?.uuid.toLowerCase();
      if (index === undefined || uuid === undefined) continue;

      found.set(index, [...(found.get(index) ?? []), { kind, note: uuid, ...(why === '' ? {} : { why }) }]);
    }

    const compared = sources.map(({ uuid }) => uuid.toLowerCase());
    return { found, seen: Object.fromEntries(compared.map((uuid) => [uuid, fresh.fingerprints.get(uuid) ?? ''])) };
  }

  /** Changed sources first, then notes close to the answer that were not compared with it as they are now. */
  async #newNotes(
    { pin, evidence, model, signal }: Work,
    sentences: readonly string[],
  ): Promise<{ refs: NoteRef[]; fingerprints: Map<string, string> }> {
    const { search, reader } = this.#dependencies;
    const { locality } = model.provider;
    const queries = [pin.question, ...sentences].filter((query) => query.trim() !== '').slice(0, MAX_SEARCHES);
    const refs = new Map<string, NoteRef>();

    for (const { sources } of pin.sentences) {
      for (const { uuid } of sources) if (evidence.has(uuid)) refs.set(uuid, { uuid, ordinal: 0 });
    }

    for (const query of queries) {
      const hits = await search.searchInLogseq({ query, locality, purpose: 'automatic' }, signal).catch((error) => {
        throw error instanceof ToolInputError ? new Error(PIN_ERROR.noSearch, { cause: error }) : error;
      });

      for (const { uuid, ordinal } of hits) {
        const key = uuid.toLowerCase();
        if (!refs.has(key)) refs.set(key, { uuid: key, ordinal });
      }
    }

    const live = await readEvidence(reader, [...refs.keys()]);
    const known = new Map(
      pin.sentences.flatMap(({ sources }) => sources.map(({ uuid, fingerprint }) => [uuid, fingerprint] as const)),
    );

    const isNew = (uuid: string): boolean => {
      const now = live.get(uuid)?.fingerprint;
      return now !== undefined && now !== known.get(uuid) && now !== pin.seen[uuid];
    };

    return {
      refs: [...refs.values()].filter(({ uuid }) => isNew(uuid)).slice(0, MAX_NEW_NOTES),
      fingerprints: new Map([...live].map(([uuid, { fingerprint }]) => [uuid, fingerprint])),
    };
  }
}

function sourcesOf({ sentences }: StoredPin): string[] {
  return sentences.flatMap(({ sources }) => sources.map(({ uuid }) => uuid));
}

type Reply = Pick<StoredPin, 'provider' | 'model' | 'question'> & { sentences: ReturnType<typeof answerSentences> };

/** A reply as it can be pinned: which model wrote it, what was asked, and each sentence with its sources. */
function readReply(messages: readonly StoredMessage[], messageId: string, graph: string): Reply {
  const reply = messages.find(({ id, role }) => id === messageId && role === 'assistant');
  if (!reply) throw new ToolInputError(PIN_ERROR.noReply);

  const { provider, model, turnId, graph: replyGraph = graph, ragSources } = reply.meta ?? {};
  if (!provider || !model) throw new ToolInputError(PIN_ERROR.noReply);
  if (replyGraph !== graph) throw new ToolInputError(PIN_ERROR.otherGraph);

  const asked = messages.filter(({ role, meta }) => role === 'user' && meta?.turnId === turnId).slice(0, 1);
  const attached = ragSources ?? asked.flatMap(({ meta }) => meta?.ragSources ?? []);
  const sentences = answerSentences(
    textOf(reply),
    attached.map(({ uuid }) => uuid),
  );
  if (sentences.length === 0) throw new ToolInputError(PIN_ERROR.noSentences);

  return { provider, model, sentences, question: truncate(asked.map(textOf).join('\n'), PIN_LIMIT.questionChars) };
}
