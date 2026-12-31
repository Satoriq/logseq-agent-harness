import type { RuntimeStorage } from '../../application/orchestrator-runtime/runtime-services.ts';
import type { ChatMemory } from './index.ts';
import type { Archive } from './graph.ts';
import { checkWords, hash } from './state.ts';
import type { Entry, Scope, Line } from './state.ts';
import { summarize } from './model.ts';
import type { Model } from './model.ts';
import { offer, snapshot } from './cards.ts';
import { linkChat, projectOfChat } from './project-link.ts';
import { offerRecords } from './project-suggestions.ts';

/** For the summarizer, when the project's name has a banned word. */
const UNNAMED_PROJECT = 'the project of this chat';

type Run = { entry: Entry; current: NonNullable<Awaited<ReturnType<ChatMemory['current']>>>; model: Model };
type Work = Run & {
  check: () => Promise<void>;
  blocked: (text: string) => boolean;
  lines: Line[];
  recover: Awaited<ReturnType<typeof recovery>>;
  policy: string;
  /** What the summarizer reads: never more than the readers of the page it writes to. */
  scope: Scope;
  project: Awaited<ReturnType<typeof projectOfChat>>;
};

async function existing(archive: Archive, entry: Entry, scope: Scope) {
  await archive.page(scope);
  if (!entry.root) return true;

  const [node] = await archive.dependencies.reader.byUuids([entry.root]);

  if (!node) {
    await archive.remove(entry);
    return false;
  }

  const ids = [entry.root, entry.summary, entry.full].filter((id): id is string => !!id);
  return (await archive.nodes(ids, scope)).size === ids.length;
}

// Model calls may outlive the chat, a privacy change or a graph switch.
function validate(memory: ChatMemory, archive: Archive, run: Run) {
  const { entry, current, model } = run;

  return async () => {
    model.signal.throwIfAborted();
    const latest = await memory.current(entry);

    if (
      !latest?.allowed ||
      latest.revision !== current.revision ||
      hash(latest.prefs) !== hash(current.prefs) ||
      memory.options.links.turnRunner.isBusy(entry.id)
    ) {
      throw new Error('Chat changed');
    }

    await archive.guard();
  };
}

async function generate(memory: ChatMemory, archive: Archive, work: Work) {
  const { entry, current, model, blocked, check, lines, recover, policy, scope, project } = work;
  const previous = entry.summary ? (await archive.texts([entry.summary], scope)).get(entry.summary) : '';
  if (previous === undefined || blocked(previous)) return;

  const topics = await archive.topics(scope, blocked);
  await check();
  const sent = [...lines, ...topics, ...recover].map((item) => item.id);
  if (entry.summary) sent.push(entry.summary);

  await auditInput({ storage: memory.options.storage, entry }, model, sent);
  const pending = await summarize(
    { ...model, check },
    {
      previous,
      messages: current.data.slice(entry.count),
      topics,
      memory: lines,
      recover: recover.map((item) => item.text),
      refused: archive.book.denied
        .filter((item) => (!item.local || scope === 'local') && !blocked(item.text))
        .map((item) => item.text),
      ...(project ? { project: blocked(project.name) ? UNNAMED_PROJECT : project.name } : {}),
    },
    blocked,
  );
  await check();
  Object.assign(entry, { pending, revision: current.revision, policy, previous: hash([topics, lines]) });
  await memory.journal.save();
}

/** A memory that became private while the model worked must not reach the page through the summary. */
async function requireSameSources(archive: Archive, { entry: saved, lines, scope, blocked }: Work) {
  const entry = saved;
  const ids = new Set((await snapshot(archive, scope, blocked)).map((line) => line.id));
  if (lines.every((line) => ids.has(line.id))) return;

  delete entry.pending;
  throw new Error('Memory changed');
}

async function persist(memory: ChatMemory, archive: Archive, work: Work) {
  const { entry, current, model, blocked, check, lines, recover, scope, project } = work;
  const result = entry.pending;
  if (!result) return;

  await check();
  if ([result.sentence, result.summary].some(blocked)) throw new Error('Blocked output');

  await requireSameSources(archive, work);

  await archive.save(entry, current.data, { scope, check });
  delete entry.project;
  if (project) entry.project = project.uuid;

  await linkChat(archive, entry, project?.uuid);
  if (project) await offerRecords(archive, entry, { project, source: model.provider.locality });

  await check();
  const fresh = await archive.topics(scope, blocked);
  const currentLines = await snapshot(archive, scope, blocked);
  if (entry.previous === hash([fresh, currentLines])) {
    await archive.updateTopics({
      entry,
      changes: result.topics,
      scope,
      blocked,
      contributors: [entry.id, ...recover.map((item) => item.chat)],
    });
    offer(archive, entry, { lines, source: model.provider.locality });
  } else entry.recover = true;

  entry.done = current.revision;
  entry.prefix = hash(current.messages);
  entry.count = current.messages.length;
  delete entry.pending;
  await memory.journal.save();
  memory.notify();
  await memory.checkSize(archive, entry);
}

export async function saveEndedChat(memory: ChatMemory, archive: Archive, run: Run) {
  const { entry, current, model } = run;
  const scope = await archive.inputScope(model.provider.locality);

  if (!(await existing(archive, entry, scope))) {
    memory.notify();
    return;
  }

  const { settings } = memory.options.storage;
  const words = await settings.bannedWords();
  const blocked = checkWords(words);
  const policy = hash([scope, current.prefs, words]);
  const verify = validate(memory, archive, run);

  const check = async () => {
    await verify();
    if (hash(await settings.bannedWords()) !== hash(words)) throw new Error('Privacy settings changed');
    if ((await archive.inputScope(model.provider.locality)) !== scope) throw new Error('Chat memory page changed');
  };

  const lines = await snapshot(archive, scope, blocked);

  if (archive.book.heading && !(await archive.dependencies.reader.byUuids([archive.book.heading])).length) {
    for (const saved of archive.entries()) saved.recover = true;
  }

  const recover = await recovery(archive, scope, blocked);
  const project = await projectOfChat(archive, current.project, scope);
  const work = { ...run, project, blocked, check, lines, recover, policy, scope };
  entry.local = current.local;

  if (!entry.pending || entry.revision !== current.revision || entry.policy !== policy) {
    delete entry.pending;
    await generate(memory, archive, work);
  }

  await persist(memory, archive, work);
}

async function recovery(archive: Archive, scope: Scope, blocked: (s: string) => boolean) {
  const entries = archive.entries().filter((record) => record.recover && record.summary);
  const texts = await archive.texts(
    entries.map((record) => record.summary as string),
    scope,
  );
  return entries.flatMap((record) => {
    const id = record.summary as string;
    const text = texts.get(id);
    return text && !blocked(text) ? [{ id, text, chat: record.id }] : [];
  });
}

async function auditInput(
  { storage, entry }: { storage: RuntimeStorage; entry: Entry },
  { provider, model }: Model,
  sentUuids: string[],
) {
  await storage.audit.record({
    kind: 'tool',
    tool: 'chat_memory_summary',
    chatId: entry.id,
    provider: provider.id,
    model,
    locality: provider.locality,
    sentUuids,
  });
}
