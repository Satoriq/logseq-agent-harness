import { CHAT_PAGE, CHAT_TOPICS_HEADING } from '../../../../core/src/contracts/chat-memory.ts';
import { chainOf } from '../../graph/graph-entities/index.ts';
import type { GNode } from '../../graph/graph-entities/index.ts';
import { GraphWriter } from '../../tools/graph-write-tools/graph-writer.ts';
import type { WriteToolDeps } from '../../tools/graph-write-tools/types.ts';
import { VisibleNotes } from '../../tools/graph-write-tools/visible-notes.ts';
import { createMissingTag } from '../../tools/graph-write-tools/graph-tags.ts';
import { tagsEdn } from '../../tools/graph-write-text.ts';
import { fullChatHeading, messageBlockText } from './full-chat-text.ts';
import type { ChatMessage } from './full-chat-text.ts';
import { unlinkChat } from './project-link.ts';
import { TOPIC_BUDGET, count, clean } from './state.ts';
import type { Entry, Scope, Book, Change, Journal } from './state.ts';

const TOPIC_CHARS = 240;
const INVALID_TOPIC = /[\r\n"<>]/u;
export class Archive {
  dependencies: WriteToolDeps;
  book: Book;
  journal: Journal;
  constructor(dependencies: WriteToolDeps, journal: Journal, graph: string) {
    this.dependencies = dependencies;
    this.journal = journal;
    this.book = journal.book(graph);
  }
  async guard() {
    await this.dependencies.ensureGraph();
    const writer = GraphWriter.forOpenGraph(this.dependencies);
    if (writer.graph !== this.book.graph) throw new Error('Graph changed');

    return writer;
  }
  async nodes(ids: string[], scope: Scope) {
    const notes = new VisibleNotes(this.dependencies, scope);
    const result = new Map<string, GNode>();
    if (!ids.length) return result;
    if (this.dependencies.graph !== this.book.graph) throw new Error('Graph changed');

    for (const node of await notes.reader.byUuids(ids)) {
      const chain = chainOf(node);
      if (node.uuid && chain.at(-1)?.title === CHAT_PAGE && notes.canSee(node, chain)) result.set(node.uuid, node);
    }

    if (this.dependencies.graph !== this.book.graph) throw new Error('Graph changed');

    return result;
  }
  /** The text of these blocks for a model. One that links to something the model can't see is left out. */
  async texts(ids: string[], scope: Scope) {
    const visible = [...(await this.nodes(ids, scope)).values()];
    const readable = await new VisibleNotes(this.dependencies, scope).readable(visible);
    return new Map(readable.map((node) => [node.uuid as string, node.title]));
  }
  /**
   * What a summarizer may read. Its output lands on the chat memory page, so a local model gets the
   * private notes only when that page is itself kept from cloud models.
   */
  async inputScope(locality: Scope): Promise<Scope> {
    if (locality === 'cloud') return 'cloud';

    const page = await this.dependencies.reader.pageByTitle(CHAT_PAGE);
    if (!page) return 'cloud';

    const notes = new VisibleNotes(this.dependencies, 'local');
    return notes.canSee(page) && !notes.canCloudSee(page, []) ? 'local' : 'cloud';
  }
  async write(chatId: string, options: Record<string, string>, remove = false) {
    const writer = await this.guard();
    const target = options.uuid ?? options['target-uuid'];
    if (target && !(await this.nodes([target], 'local')).size) throw new Error('Archive target moved');
    if (!writer.isForOpenGraph) throw new Error('Graph changed');

    const result = await writer.apply(remove ? ['remove', 'block'] : ['upsert', 'block'], options);
    const id = options.uuid ?? (await writer.resultUuids(result))[0];
    if (!id) throw new Error('Missing saved block id');

    await this.dependencies.audit?.record({ kind: 'write', tool: 'chat_memory', chatId, targetUuids: [id] });
    return id;
  }
  async add(chat: string, text: string, parent?: string) {
    return this.write(chat, {
      ...(parent ? { 'target-uuid': parent } : { 'target-page': CHAT_PAGE }),
      pos: 'last-child',
      content: clean(text),
    });
  }
  async page(scope: Scope) {
    const page = await this.dependencies.reader.pageByTitle(CHAT_PAGE);
    if (page && page.ident !== null) throw new Error('The chat memory target is not a regular page.');
    if (page && !new VisibleNotes(this.dependencies, scope).canSee(page)) throw new Error('Chat memory is hidden');

    return page;
  }
  async heading(entry: Entry, scope: Scope) {
    const page = await this.page(scope);

    if (!page) {
      const writer = await this.guard();
      await createMissingTag(writer, 'ai');
      await (await this.guard()).apply(['upsert', 'page'], { page: CHAT_PAGE, 'update-tags': tagsEdn(['ai']) });
      const created = await this.page(scope);
      await this.dependencies.audit?.record({
        kind: 'write',
        tool: 'chat_memory_page',
        chatId: entry.id,
        targetUuids: created?.uuid ? [created.uuid] : [],
      });
    }

    const { book } = this;

    if (book.heading) {
      const [node] = await this.dependencies.reader.byUuids([book.heading]);
      if (node && !(await this.nodes([book.heading], scope)).size) throw new Error('Hidden topic heading');
      if (node) return;

      book.owners = {};
      for (const item of this.entries()) item.recover = true;
    }

    book.heading = await this.write(entry.id, {
      'target-page': CHAT_PAGE,
      pos: 'first-child',
      content: CHAT_TOPICS_HEADING,
    });
    await this.journal.save();
  }
  entries() {
    return this.journal.state.entries.filter((record) => record.graph === this.book.graph && !record.deleted);
  }
  private rememberTopics(groupId: number, nodes: GNode[]) {
    for (const node of nodes) if (node.uuid && node.parentId === groupId) this.book.owners[node.uuid] ??= [];
  }
  async topics(scope: Scope, blocked: (text: string) => boolean, fast = false) {
    const { heading } = this.book;
    if (!heading) return [];

    const group = (await this.nodes([heading], scope)).get(heading);
    if (!group?.pageId) return [];

    const notes = new VisibleNotes(this.dependencies, scope);
    const nodes = fast
      ? [...(await this.nodes(Object.keys(this.book.owners), scope)).values()]
      : await this.dependencies.reader.pageBlocksWithChains(group.pageId);

    if (!fast) this.rememberTopics(group.id, nodes);

    const visible = nodes.filter(
      (n) => n.parentId === group.id && n.uuid && notes.canSee(n, chainOf(n)) && !blocked(n.title),
    );
    return (await notes.readable(visible)).map((n) => ({ id: n.uuid as string, text: n.title }));
  }
  private async removable(ids: string[]) {
    const nodes = await this.nodes(ids, 'local');

    if (nodes.size !== ids.length) {
      const existing = await this.dependencies.reader.byUuids(ids);

      if (existing.some((n) => n.uuid && !nodes.has(n.uuid) && chainOf(n).at(-1)?.title === CHAT_PAGE)) {
        throw new Error('Archive is hidden');
      }
    }

    return nodes;
  }
  async remove(saved: Entry) {
    const entry = saved;
    await unlinkChat(this, entry);
    const ids = Object.entries(this.book.owners)
      .filter(([, owners]) => owners.includes(entry.id))
      .map(([id]) => id);
    if (entry.root) ids.push(entry.root);

    const nodes = await this.removable(ids);

    for (const id of ids) {
      const owners = this.book.owners[id] ?? [];

      for (const record of this.entries()) {
        if (owners.includes(record.id) && record.id !== entry.id) record.recover = true;
      }

      if (nodes.has(id)) await this.write(entry.id, { uuid: id }, true);

      delete this.book.owners[id];
    }

    {
      entry.deleted = true;
      delete entry.pending;
      this.journal.cards = this.journal.cards.filter((c) => c.chat !== entry.id);
    }

    await this.journal.save();
  }
  async updateTopics({
    entry,
    changes,
    scope,
    blocked,
    contributors,
  }: {
    entry: Entry;
    changes: Change[];
    scope: Scope;
    blocked: (s: string) => boolean;
    contributors: string[];
  }) {
    const lines = await this.topics(scope, blocked);

    if (!changes.length || !validChanges(lines, changes, blocked)) {
      Object.assign(entry, { recover: true });
      return;
    }

    for (const change of changes) {
      const [first, ...rest] = change.replace;
      const owners = new Set([...contributors, ...change.replace.flatMap((id) => this.book.owners[id] ?? [])]);
      const id = first
        ? await this.write(entry.id, { uuid: first, content: clean(change.text) })
        : await this.add(entry.id, change.text, this.book.heading);
      this.book.owners[id] = [...owners];

      for (const extra of rest) {
        await this.write(entry.id, { uuid: extra }, true);
        delete this.book.owners[extra];
      }
    }

    if (changes.length) for (const item of this.entries()) if (contributors.includes(item.id)) item.recover = false;
  }
  async save(record: Entry, data: ChatMessage[], { scope, check }: { scope: Scope; check: () => Promise<void> }) {
    const entry = record;
    const result = entry.pending;
    if (!result) return;

    await this.heading(entry, scope);
    const chat = entry.id;
    const persist = () => this.journal.save();
    if (!entry.root) {
      entry.root = await this.add(chat, result.sentence);
      await persist();
    } else await this.write(chat, { uuid: entry.root, content: clean(result.sentence) });
    if (!entry.summary) {
      entry.summary = await this.add(chat, result.summary, entry.root);
      await persist();
    } else await this.write(chat, { uuid: entry.summary, content: clean(result.summary) });

    const heading = fullChatHeading(data, entry.choice);
    if (!entry.full) {
      entry.full = await this.add(chat, heading, entry.root);
      await persist();
    } else await this.write(chat, { uuid: entry.full, content: clean(heading) });

    for (const item of data.slice(entry.blocks.length)) {
      await check();
      entry.blocks.push(await this.add(chat, messageBlockText(item, entry.choice), entry.full));
      await persist();
    }
  }
}

export function validChanges(
  lines: { id: string; text: string }[],
  changes: Change[],
  blocked: (s: string) => boolean,
) {
  const ids = new Set(lines.map((line) => line.id));

  for (const change of changes) {
    if (
      !change.text.trim() ||
      change.text.length > TOPIC_CHARS ||
      INVALID_TOPIC.test(change.text) ||
      blocked(change.text) ||
      change.replace.some((id) => !ids.delete(id))
    ) {
      return false;
    }
  }

  return count([...lines.filter((l) => ids.has(l.id)), ...changes].map((l) => l.text).join(' ')) <= TOPIC_BUDGET;
}
