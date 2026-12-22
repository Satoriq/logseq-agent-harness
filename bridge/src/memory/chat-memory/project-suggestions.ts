import { randomUUID } from 'node:crypto';
import { isRecord } from '../../../../core/src/shared/guards.ts';
import { MAX_MEMORY_LINE_CHARS } from '../../tools/graph-write-tools/graph-write-tools-constants.ts';
import type { WriteCall } from '../../tools/graph-write-tools/approval-flow.ts';
import { AiTag } from '../../tools/graph-write-tools/ai-tag.ts';
import { prepareProjectRecord, RECORD_TOOL } from '../../tools/graph-write-tools/record-in-project.ts';
import { VisibleNotes } from '../../tools/graph-write-tools/visible-notes.ts';
import type { Archive } from './graph.ts';
import { clean } from './state.ts';
import type { Card, Entry, ProjectRecordEdit, Scope } from './state.ts';

/** Decisions, questions and results that a chat of a project suggests for the project's own page. */

const SUGGESTED_KINDS: ReadonlyMap<string, string> = new Map([
  ['decision', 'Decision'],
  ['question', 'Open question'],
  ['experiment', 'Experiment'],
  ['state', 'Current state'],
  ['problem', 'Problem'],
  ['idea', 'Idea'],
]);
const MAX_RECORDS = 5;
const DEFAULT_TAG = 'ai';
const LINE_BREAK = /[\r\n]/u;
const CHANGED = 'The project changed since this suggestion. Nothing was applied.';

function isLine(text: unknown): text is string {
  return typeof text === 'string' && text.length <= MAX_MEMORY_LINE_CHARS && !LINE_BREAK.test(text);
}

function parseRecord(item: unknown): (ProjectRecordEdit & { quote: string }) | null {
  if (!isRecord(item)) return null;

  const { kind, text, why = '', quote } = item;
  if (typeof kind !== 'string' || !SUGGESTED_KINDS.has(kind)) return null;
  if (!isLine(text) || !isLine(why) || !isLine(quote)) return null;

  return { kind, text: clean(text), why: clean(why), quote: quote.trim() };
}

/** Keeps only what the user said: each one has to quote words of a message that is theirs. */
export function parseRecords(
  raw: unknown,
  data: readonly { role: string; text: string }[],
  blocked: (text: string) => boolean,
): ProjectRecordEdit[] {
  if (!Array.isArray(raw)) return [];

  const said = data.filter(({ role }) => role === 'user').map(({ text }) => text);
  return raw.slice(0, MAX_RECORDS).flatMap((item): ProjectRecordEdit[] => {
    const parsed = parseRecord(item);
    if (!parsed) return [];

    const { quote, ...edit } = parsed;
    const isSaid = quote !== '' && said.some((text) => text.includes(quote));
    return isSaid && edit.text !== '' && !blocked(edit.text) && !blocked(edit.why) ? [edit] : [];
  });
}

/** What the project's page says already is not suggested again. */
async function knownLines({ dependencies: { reader } }: Archive, uuid: string): Promise<Set<string>> {
  const [page] = await reader.byUuids([uuid]);
  if (!page) return new Set();

  return new Set((await reader.pageBlocks(page.id)).map(({ title }) => title.trim().toLowerCase()));
}

export async function offerRecords(
  archive: Archive,
  entry: Entry,
  { project, source }: { project: { uuid: string; name: string }; source: Scope },
): Promise<void> {
  const records = entry.pending?.records ?? [];
  if (records.length === 0) return;

  const known = await knownLines(archive, project.uuid);
  const { cards } = archive.journal;

  for (const { kind, text, why } of records) {
    const isRefused = archive.book.denied.some((item) => item.text === text);
    const isWaiting = cards.some((card) => card.project?.uuid === project.uuid && card.after === text);
    if (isRefused || isWaiting || known.has(text.toLowerCase())) continue;

    cards.push({
      ...{ id: randomUUID(), graph: entry.graph, chat: entry.id, source, kind: 'add', before: '', after: text },
      ...{ topic: SUGGESTED_KINDS.get(kind) ?? kind, target: '', hash: '' },
      local: entry.local === true || source === 'local',
      home: project.name,
      project: { uuid: project.uuid, kind, why },
    });
  }
}

async function recordCall(archive: Archive, card: Card): Promise<WriteCall> {
  const { dependencies } = archive;
  if (!card.project) throw new Error(CHANGED);

  const { uuid, kind, why } = card.project;
  const locality = card.local ? 'local' : 'cloud';
  const writer = await archive.guard();
  return {
    writer,
    notes: new VisibleNotes(dependencies, locality),
    aiTag: await new AiTag(dependencies.aiTag ?? DEFAULT_TAG).forWrite(writer),
    toolContext: { locality, homeProject: uuid },
    toolArguments: { kind, text: card.after, ...(why ? { why } : {}) },
  };
}

/** The user clicked Apply on it. */
export async function applyRecord(archive: Archive, card: Card): Promise<void> {
  const call = await recordCall(archive, card);
  const prepared = await prepareProjectRecord(call);

  try {
    if (prepared.approval.warnings.length > 0) throw new Error('This change needs review in a chat.');

    await archive.guard();
    const { targetUuids } = await prepared.apply({});

    await archive.dependencies.audit?.record({
      ...{ kind: 'write', chatId: card.chat, tool: RECORD_TOOL, targetUuids, outcome: 'applied' },
      locality: call.toolContext.locality,
    });
  } finally {
    await prepared.cleanup?.();
  }
}
