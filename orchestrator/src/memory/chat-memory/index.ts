import { ORCHESTRATOR_EVENT } from '../../../../core/src/contracts/orchestrator-events.ts';
import { INBOX_CHAT_ID, APPS_CHAT_ID } from '../../../../core/src/contracts/fixed-chats.ts';
import type { DataPaths } from '../../configuration/orchestrator-configuration/index.ts';
import type { RuntimeLinks, RuntimeStorage } from '../../application/orchestrator-runtime/runtime-services.ts';
import type { WriteToolDeps } from '../../tools/graph-write-tools/types.ts';
import type { RunningTurn } from '../../chats/turn-runner/types.ts';
import { log } from '../../observability/orchestrator-logger/index.ts';
import { Archive } from './graph.ts';
import {
  Journal,
  checkWords,
  conversation,
  forbidden,
  hash,
  IDLE_MS,
  MAX_TRIES,
  count,
  TOPIC_BUDGET,
} from './state.ts';
import type { StoredMessage } from '../../chats/chat-store/index.ts';
import type { Entry, Scope } from './state.ts';
import { seesAll, wasRefused } from './audience.ts';
import { saveEndedChat } from './save-ended-chat.ts';

import { offerCompact, decide } from './cards.ts';
import { chatStoppedByBannedWord, unsavedChatsWarning } from './unsaved-chats.ts';

export type BackgroundOptions = {
  paths: DataPaths;
  links: RuntimeLinks;
  storage: RuntimeStorage;
  dependencies: WriteToolDeps;
};
const TICK_MS = 60_000;

function excluded({ mode, provider, chatId }: RunningTurn) {
  return mode !== undefined || provider.id === 'echo' || [INBOX_CHAT_ID, APPS_CHAT_ID].includes(chatId);
}

export class ChatMemory {
  options: BackgroundOptions;
  journal: Journal;
  #timer?: ReturnType<typeof setInterval>;
  #controller = new AbortController();
  #busy = false;
  #again = false;
  #deciding = false;
  // Metadata changes on every append. Avoid reopening every archived transcript on every timer tick.
  readonly #verified = new Map<string, string>();
  #compact = false;
  #unsaved: NonNullable<Awaited<ReturnType<typeof chatStoppedByBannedWord>>>[] = [];
  constructor(options: BackgroundOptions) {
    this.options = options;
    this.journal = new Journal(options.paths);
  }
  get busy() {
    return this.#busy || this.#deciding;
  }
  get graph() {
    return this.options.dependencies.graph;
  }
  start() {
    this.#timer = setInterval(() => this.schedule(), TICK_MS);
    this.#timer.unref();
    this.schedule();
  }
  stop() {
    clearInterval(this.#timer);
    this.#controller.abort();
  }
  schedule(compact = false) {
    this.#compact ||= compact;

    if (this.busy) {
      this.#again = true;
      return;
    }

    void this.tick().catch(() => log.warn('Could not check chat memory'));
  }
  async openGraph() {
    try {
      await this.options.dependencies.ensureGraph();
      return this.graph ?? undefined;
    } catch {
      return undefined;
    }
  }
  async turnStarted(turn: RunningTurn) {
    const { chatId: id, provider, modelId } = turn;
    const graph = turn.graph;
    if (!graph || excluded(turn)) return;

    await this.journal.ready;
    const { entries } = this.journal.state;
    this.#verified.delete(id);
    const prior = entries.find((record) => record.id === id);
    if (prior?.deleted) return;

    if (prior && prior.graph !== graph) {
      this.schedule();
      return;
    }

    const switched = endPrevious(entries, graph, id);
    const choice = { provider: provider.id, model: modelId };
    if (prior) {
      Object.assign(prior, { end: false, tries: 0, at: Date.now(), choice });
      delete prior.pending;
    } else entries.push({ id, choice, at: Date.now(), graph, count: 0, tries: 0, end: false, blocks: [] });

    await this.journal.save();
    if (switched) this.schedule();
  }
  async archive() {
    await this.journal.ready;
    const { dependencies } = this.options;
    await dependencies.ensureGraph();
    if (!dependencies.graph) throw new Error('No graph open');

    return new Archive(dependencies, this.journal, dependencies.graph);
  }
  async blocked() {
    return checkWords(await this.options.storage.settings.bannedWords());
  }
  async topics(scope: Scope) {
    await this.journal.ready;
    if (!this.graph || !this.journal.book(this.graph).heading) return [];

    const archive = await this.archive();
    const lines = await archive.topics(scope, await this.blocked(), true);
    let budget = TOPIC_BUDGET;
    return lines.filter((line) => {
      budget -= count(line.text);
      return budget >= 0;
    });
  }
  async cards() {
    await this.journal.ready;
    if (!this.journal.cards.length) return [];

    const archive = await this.archive();
    return this.journal.cards
      .filter((c) => c.graph === archive.book.graph)
      .map(({ id, kind, graph, before, after, topic, local, home, project }) => ({
        ...{ id, kind, graph, before, after, topic, local },
        ...(home === undefined ? {} : { home }),
        ...(project?.why ? { why: project.why } : {}),
      }));
  }
  notify() {
    this.options.links
      .eventLog(INBOX_CHAT_ID)
      .append(ORCHESTRATOR_EVENT.memorySuggestions, { count: this.journal.cards.length });
  }
  async decision(id: string, apply: boolean) {
    if (this.#deciding) throw new Error('Another memory change is in progress');

    this.#deciding = true;

    try {
      const archive = await this.archive();
      const card = this.journal.cards.find((c) => c.id === id && c.graph === archive.book.graph);
      if (!card) throw new Error('Suggestion unavailable');

      if (apply) {
        const entry = this.journal.state.entries.find((record) => record.id === card.chat);

        if (!entry || entry.deleted || !(await this.current(entry)) || archive.book.graph !== entry.graph) {
          throw new Error('Chat changed or unavailable');
        }
      }

      await decide(archive, card, { apply, blocked: await this.blocked() });
      this.notify();
    } finally {
      this.#deciding = false;
    }

    if (apply || this.#again) this.schedule(apply);
  }
  async current(entry: Entry) {
    const { store, settings } = this.options.storage;
    const chat = await store.get(entry.id);
    if (!chat) return null;

    const messages = await store.messages(entry.id);

    if (
      !messages.length ||
      messages.some((m) => m.meta?.graph !== entry.graph || m.meta.mode !== undefined || m.meta.provider === 'echo')
    ) {
      return null;
    }

    if (forbidden(messages, chat.title, await this.blocked())) return null;

    const { shares = {} } = chat;
    if (wasRefused(messages, shares, this.options.links.turnRunner.providers())) return null;

    const { local, data } = conversation(messages);
    const prefs = await settings.chatMemory();
    return {
      messages,
      local,
      data,
      shares,
      project: chat.project,
      allowed: !chat.queue?.length && (local ? prefs.local : prefs.cloud),
      prefs,
      revision: hash([messages, chat.title]),
    };
  }
  async retainArchive(id: string, retain: boolean) {
    await this.journal.ready;
    const entry = this.journal.state.entries.find((item) => item.id === id);
    if (!entry || entry.deleted || (!retain && !entry.retained)) return;

    entry.retained = retain;
    await this.journal.save();
  }
  async afterTurn(id: string) {
    await this.journal.ready;
    const entry = this.journal.state.entries.find((record) => record.id === id);
    if (entry?.end || entry?.root || this.#compact) this.schedule();
  }
  private async fingerprint(entry: Entry, policy: string) {
    const chat = await this.options.storage.store.get(entry.id);
    return chat ? hash([chat.updatedAt, chat.title, chat.shares, policy, entry.at]) : '';
  }
  private async scan(archive: Archive, list: Entry[], now: number) {
    const policy = hash(await this.options.storage.settings.bannedWords());

    for (const entry of list) {
      if (this.#controller.signal.aborted) break;
      if (this.options.links.turnRunner.isBusy(entry.id)) continue;

      try {
        await this.scanEntry(archive, entry, { policy, now });
      } catch {
        entry.tries++;
        await this.journal.save();
        log.warn('Chat memory processing failed', { attempt: entry.tries });
      }
    }
  }
  private async scanEntry(archive: Archive, entry: Entry, { policy, now }: { policy: string; now: number }) {
    const stamp = await this.fingerprint(entry, policy);

    if (!stamp && isKeptArchive(entry)) {
      await this.dropOpenWork(entry);
      return;
    }

    if (stamp && this.#verified.get(entry.id) === stamp) return;

    const previous = entry.done;
    await this.process(archive, entry, now);
    if (stamp && entry.done && entry.done !== previous) this.#verified.set(entry.id, stamp);
  }
  /** The archive of a deleted chat stays searchable, but nothing more is made from that chat. */
  private async dropOpenWork(saved: Entry) {
    const entry = saved;
    if (!entry.pending && !this.journal.cards.some((card) => card.chat === entry.id)) return;

    delete entry.pending;
    this.journal.cards = this.journal.cards.filter((card) => card.chat !== entry.id);
    await this.journal.save();
    this.notify();
  }
  async tick(now = Date.now()) {
    if (this.busy || this.#controller.signal.aborted) return;

    this.#busy = true;

    try {
      await this.journal.ready;
      const { entries } = this.journal.state;
      if (!entries.length) return;

      const archive = await this.archive();
      await archive.guard();
      const list = archive.entries();
      const checks = this.#compact;
      this.#compact = false;

      await this.scan(archive, list, now);
      this.warnUnsaved();

      if (checks) {
        const latest = list.filter((record) => !record.deleted && !record.retained).sort((x, y) => y.at - x.at)[0];
        if (latest && !this.options.links.turnRunner.isBusy(latest.id)) await this.checkSize(archive, latest);
        else this.#compact = true;
      }
    } finally {
      this.#busy = false;

      if (this.#again) {
        this.#again = false;
        this.schedule();
      }
    }
  }
  async model(entry: Entry) {
    const { model } = await this.options.storage.settings.chatMemory();
    const choice = model ?? entry.choice;
    const provider = this.options.links.turnRunner.providers().find((p) => p.id === choice.provider);
    if (!provider?.complete) return;

    return { model: choice.model, provider, signal: this.#controller.signal };
  }
  async checkSize(archive: Archive, entry: Entry) {
    const { limit, cloud, local } = await this.options.storage.settings.chatMemory();
    if (!limit || (!cloud && !local)) return;

    const model = await this.model(entry);
    if (!model) return;

    const before = this.journal.cards.length;
    await offerCompact(archive, entry, { model, limit, blocked: await this.blocked() });

    if (this.journal.cards.length !== before) {
      await this.journal.save();
      this.notify();
    }
  }
  private warnUnsaved() {
    const warning = unsavedChatsWarning(this.#unsaved);
    this.#unsaved = [];
    if (warning) this.options.links.eventLog(INBOX_CHAT_ID).append(ORCHESTRATOR_EVENT.chatNotSaved, warning);
  }
  /** A chat may be left out for good, or because it changed; only a left-out one is worth a warning. */
  private async stopSaving(archive: Archive, entry: Entry, isLeftOut: boolean) {
    const unsaved = isLeftOut ? await chatStoppedByBannedWord(this.options.storage, entry) : undefined;
    await archive.remove(entry);
    if (unsaved) this.#unsaved.push(unsaved);

    this.notify();
  }
  private async process(archive: Archive, entry: Entry, now: number) {
    const current = await this.current(entry);

    if (!current || changedHistory(entry, current.messages)) {
      await this.stopSaving(archive, entry, !current);
      return;
    }

    if (entry.done === current.revision) {
      this.#verified.set(
        entry.id,
        await this.fingerprint(entry, hash(await this.options.storage.settings.bannedWords())),
      );
      return;
    }

    if (!current.allowed || !isDue(entry, current.messages, now)) return;

    const model = await this.model(entry);
    if (!model) return;

    // Unless you chose a model for summaries, the chat's last model writes them: only from what it may see.
    if (!current.prefs.model && !seesAll(current.messages, current.shares, model.provider)) return;

    await saveEndedChat(this, archive, { entry, current, model });
  }
}

function endPrevious(entries: Entry[], graph: string, id: string) {
  const last = entries
    .filter((record) => record.graph === graph && !record.deleted)
    .sort((left, right) => right.at - left.at)[0];
  // Make a new chat discoverable on its first hand-off only. Later edits wait for idle.
  if (!last || last.id === id || last.count > 0 || last.switched) return false;

  last.switched = true;
  last.end = true;
  return true;
}

/** Ended, with something new to save, and not given up on. */
function isDue(entry: Entry, messages: StoredMessage[], now: number): boolean {
  return entry.tries < MAX_TRIES && entry.count < messages.length && ended(entry, now, messages.at(-1)?.ts);
}

function isKeptArchive({ retained, done, root }: Entry): boolean {
  return Boolean(retained && done && root);
}

export function ended(entry: Entry, now: number, last?: number) {
  return (entry.end && entry.count === 0) || now - Math.max(last ?? 0, entry.at) >= IDLE_MS;
}

function changedHistory(entry: Entry, messages: unknown[]) {
  return entry.prefix !== undefined && entry.prefix !== hash(messages.slice(0, entry.count));
}
