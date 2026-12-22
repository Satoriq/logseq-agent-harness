import { randomUUID } from 'node:crypto';
import { writeFileAtomic } from '../../configuration/bridge-configuration/index.ts';
import { MemoryEntries } from '../../tools/graph-write-tools/memory-entries.ts';
import { VisibleNotes } from '../../tools/graph-write-tools/visible-notes.ts';
import { MemoryWriteQueue } from '../../tools/graph-write-tools/memory-changes.ts';
import { prepareRemember, prepareForget } from '../../tools/graph-write-tools/memory-tools.ts';
import { AiTag } from '../../tools/graph-write-tools/ai-tag.ts';
import type { WriteCall } from '../../tools/graph-write-tools/approval-flow.ts';
import { hash, count } from './state.ts';
import type { Entry, Scope, Card, Line, Edit } from './state.ts';
import type { Archive } from './graph.ts';
import { applyRecord } from './project-suggestions.ts';
import { compact } from './model.ts';
import type { Model } from './model.ts';

const DEFER_WORDS = 250;
const MAX_REFUSALS = 20;

function candidate(edit: Edit, lines: Line[]) {
  const old = lines.find((item) => item.id === edit.id);
  if (edit.kind === 'add' ? !!edit.id : !old) return null;
  if (edit.kind !== 'remove' && !edit.text) return null;
  if (lines.some((item) => item.text === edit.text)) return null;

  return { old, after: edit.kind === 'remove' ? '' : edit.text, before: old?.text ?? '' };
}

const writes = new MemoryWriteQueue();
const changed = 'Memory changed since this suggestion. Nothing was applied.';

export async function snapshot(archive: Archive, scope: Scope, blocked: (s: string) => boolean) {
  const { dependencies } = archive;
  if (!dependencies.memory) return [];

  const entries = await MemoryEntries.read(new VisibleNotes(dependencies, scope), dependencies.memory.title);
  const lines = await entries.lines();
  return lines.filter((line) => !blocked(line.text) && !blocked(line.topic));
}

function display(lines: Line[]) {
  return lines.map((l) => (l.topic ? `${l.topic} — ${l.text}` : l.text)).join('\n');
}

export function offer(archive: Archive, entry: Entry, { lines, source }: { lines: Line[]; source: Scope }) {
  const { cards } = archive.journal;

  if (!entry.pending) return;

  for (const edit of entry.pending.suggestions) {
    const proposed = candidate(edit, lines);
    if (!proposed) continue;

    const { old, before, after } = proposed;

    if (
      archive.book.denied.some((item) => item.text === (after || before)) ||
      cards.some((c) => c.graph === entry.graph && c.after === after && c.before === before)
    ) {
      continue;
    }

    const existing = old ?? { id: '', topic: edit.topic, local: false };
    cards.push({
      id: randomUUID(),
      graph: entry.graph,
      chat: entry.id,
      source,
      kind: edit.kind,
      topic: existing.topic,
      before,
      after,
      target: existing.id,
      local: [entry.local, existing.local, source === 'local'].some(Boolean),
      hash: hash(old ?? null),
    });
  }
}

function checkedCompact(result: Line[], size: number, limit: number) {
  const after = display(result);

  if (
    new Set(result.map((l) => l.text)).size !== result.length ||
    !after ||
    count(after) >= size ||
    count(after) > limit
  ) {
    throw new Error('Compaction did not fit');
  }

  return after;
}

export async function offerCompact(
  archive: Archive,
  entry: Entry,
  { model, limit, blocked }: { model: Model; limit: number; blocked: (s: string) => boolean },
) {
  const { journal, book } = archive;
  if (!limit || journal.cards.some((c) => c.graph === entry.graph && c.kind === 'compact')) return;

  const source = model.provider.locality;
  const lines = await snapshot(archive, source, blocked);
  const before = display(lines);
  const size = count(before);
  if (size <= limit || size < (book.defer ?? 0) || book.compactHash === hash([limit, lines])) return;

  await archive.guard();
  await archive.dependencies.audit?.record({
    kind: 'tool',
    tool: 'memory_compact',
    chatId: entry.id,
    locality: source,
    provider: model.provider.id,
    model: model.model,
    sentUuids: lines.map((l) => l.id),
  });
  const result = await compact(model, lines, { limit, blocked });
  await archive.guard();
  if (hash(await snapshot(archive, source, blocked)) !== hash(lines)) return;

  const after = checkedCompact(result, size, limit);
  book.compactHash = hash([limit, lines]);
  journal.cards.push({
    id: randomUUID(),
    graph: entry.graph,
    chat: entry.id,
    kind: 'compact',
    source,
    topic: 'AI Memory',
    before,
    after,
    target: '',
    local: source === 'local' || lines.some((l) => l.local),
    hash: hash(lines),
    lines: result,
    size,
  });
}

async function checkTarget(notes: VisibleNotes, title: string, { card, line }: { card: Card; line: Line }) {
  if (line.id) {
    const node = await (await MemoryEntries.read(notes, title)).require(line.id);
    if (node.title !== card.before && card.kind !== 'compact') throw new Error(changed);
    if (card.kind === 'compact' && node.title !== line.text) throw new Error(changed);
  }
}

function writeArguments(line: Line, remove: boolean) {
  if (remove) return { uuid: line.id };

  return { text: line.text, ...(line.topic ? { topic: line.topic } : {}), ...(line.id ? { replaces: line.id } : {}) };
}

async function applyOne(archive: Archive, card: Card, { line, remove = false }: { line: Line; remove?: boolean }) {
  const { dependencies } = archive;
  if (!dependencies.memory) throw new Error('Memory disabled');

  const writer = await archive.guard();
  const locality = card.local ? 'local' : 'cloud';
  const notes = new VisibleNotes(dependencies, locality);

  await checkTarget(notes, dependencies.memory.title, { card, line });
  const call: WriteCall = {
    writer,
    notes,
    aiTag: remove ? null : await new AiTag(dependencies.aiTag ?? 'ai').forWrite(writer),
    toolContext: { locality, requireMemoryApproval: true },
    toolArguments: writeArguments(line, remove),
  };
  const prepared = remove
    ? await prepareForget(dependencies.memory, call)
    : await prepareRemember(dependencies.memory, writes, call);

  if (
    prepared.approval.warnings.some(
      (warning) => !(card.local && warning.startsWith('Cloud models will no longer see this memory')),
    )
  ) {
    throw new Error('This change needs review in a chat.');
  }

  await archive.guard();
  const result = await prepared.apply({});
  await dependencies.audit?.record({
    kind: 'write',
    chatId: card.chat,
    tool: remove ? 'forget' : 'remember',
    targetUuids: result.targetUuids,
    locality,
    outcome: 'applied',
  });
}

async function applyCompact(archive: Archive, card: Card, lines: Line[]) {
  if (!card.lines?.length || display(card.lines) !== card.after) throw new Error(changed);

  await writeFileAtomic(archive.journal.paths.memoryBackup, JSON.stringify({ graph: card.graph, lines }));
  const kept = new Set<string>();

  // Write every replacement first. A failed insertion leaves the old lines intact.
  for (const line of card.lines) {
    const same = lines.find((old) => old.text === line.text && old.topic === line.topic);
    if (same) kept.add(same.id);
    else await applyOne(archive, card, { line });
  }

  for (const line of lines) if (!kept.has(line.id)) await applyOne(archive, card, { line, remove: true });
}

async function applyCard(archive: Archive, card: Card, blocked: (s: string) => boolean) {
  const lines = await snapshot(archive, card.source, blocked);
  const baseline = card.kind === 'compact' ? lines : (lines.find((item) => item.id === card.target) ?? null);
  if (hash(baseline) !== card.hash || [card.after, card.topic, card.before].some(blocked)) throw new Error(changed);
  if (card.kind === 'compact') return applyCompact(archive, card, lines);

  const line = { text: card.after, topic: card.topic, id: card.target, local: card.local };
  await applyOne(archive, card, { line, remove: card.kind === 'remove' });
}

export async function decide(
  archive: Archive,
  card: Card,
  { apply, blocked }: { apply: boolean; blocked: (s: string) => boolean },
) {
  const { journal, book } = archive;

  if (apply && card.project) {
    if ([card.after, card.project.why].some(blocked)) throw new Error(changed);

    await applyRecord(archive, card);
  } else if (apply) await applyCard(archive, card, blocked);
  else if (card.kind === 'compact') book.defer = (card.size ?? 0) + DEFER_WORDS;
  else {
    book.denied = [
      ...book.denied,
      { text: card.after || card.before, local: card.local || card.source === 'local' },
    ].slice(-MAX_REFUSALS);
  }

  journal.cards = journal.cards.filter((item) => item.id !== card.id);
  await journal.save();
}
