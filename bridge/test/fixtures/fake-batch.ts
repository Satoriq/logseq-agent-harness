import type { BatchOutcome, BlockOperation, GraphBatch } from '../../src/tools/logseq-cli/index.ts';
import type { E, FakeLogseq } from './fake-graph.ts';

const STATUS = 'logseq.property/status';
const TAGS = 'block/tags';

/** Logseq's graph server for a FakeLogseq: guards first, then all operations or none. */
export class FakeBatches {
  readonly sent: GraphBatch[] = [];
  /** Runs just before a batch is checked, like an edit in the last moment. */
  before: (() => void) | null = null;
  /** Operations that this Logseq doesn't know. It skips them and still answers ok. */
  readonly skipped = new Set<BlockOperation['kind']>();
  isAvailable = true;
  readonly #fake: FakeLogseq;

  constructor(fake: FakeLogseq) {
    this.#fake = fake;
  }

  apply = async (batch: GraphBatch): Promise<BatchOutcome> => {
    if (!this.isAvailable) return 'unavailable';

    this.sent.push(batch);
    this.before?.();
    this.before = null;
    const matches = batch.guards.every(({ uuid, text }) => {
      const entity = this.#find(uuid);
      return entity !== undefined && (text === undefined || entity.title === text);
    });
    if (!matches) return 'outdated';

    for (const operation of batch.operations) if (!this.skipped.has(operation.kind)) this.#run(operation);

    return 'accepted';
  };

  #find(uuid: string): E | undefined {
    return [...this.#fake.byId.values()].find((entity) => entity.uuid === uuid);
  }

  #need(uuid: string): E {
    const entity = this.#find(uuid);
    if (!entity) throw new Error(`no block ${uuid}`);

    return entity;
  }

  #remove(entity: E): void {
    for (const child of [...this.#fake.byId.values()].filter(({ parent }) => parent === entity.id)) {
      this.#remove(child);
    }

    this.#fake.byId.delete(entity.id);
  }

  #setProperty(entity: E, ident: string, value: unknown): void {
    const id = (value as { id?: number }).id;

    if (ident === TAGS) entity.tags = [...new Set([...(entity.tags ?? []), ...(id === undefined ? [] : [id])])];
    else if (ident === STATUS) entity.status = this.#fake.byId.get(id ?? -1)?.title ?? '';
    else entity.props = { ...entity.props, [ident]: id ?? (value as number | string | boolean) };
  }

  #removeProperty(entity: E, ident: string): void {
    if (ident === STATUS) delete entity.status;
    else if (entity.props) delete entity.props[ident];
  }

  #insert({ uuid, text, target, place }: Extract<BlockOperation, { kind: 'insert' }>): void {
    const at = this.#need(target);
    const id = Math.max(...this.#fake.byId.keys()) + 1;
    const isAfter = place === 'after';
    this.#fake.byId.set(id, {
      id,
      uuid,
      title: text,
      page: at.page ?? at.id,
      parent: isAfter ? (at.parent as number) : at.id,
      order: isAfter ? `${at.order}V` : place === 'last-child' ? `zz${id}` : 'Zz',
    });
  }

  #run(operation: BlockOperation): void {
    switch (operation.kind) {
      case 'save-text':
        this.#need(operation.uuid).title = operation.text;
        break;
      case 'set-property':
        this.#setProperty(this.#need(operation.uuid), operation.ident, operation.value);
        break;
      case 'remove-property':
        this.#removeProperty(this.#need(operation.uuid), operation.ident);
        break;
      case 'remove-value': {
        const entity = this.#need(operation.uuid);
        entity.tags = (entity.tags ?? []).filter((tag) => tag !== operation.id);
        break;
      }
      case 'delete':
        for (const uuid of operation.uuids) this.#remove(this.#need(uuid));
        break;
      case 'insert':
        this.#insert(operation);
        break;
    }
  }
}
