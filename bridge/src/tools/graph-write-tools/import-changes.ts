import { compareByOrder } from '../../../../core/src/graph/block-order.ts';
import type { GNode } from '../../../../core/src/graph/graph-entities.ts';
import { sectionText } from '../../../../core/src/import/import-outline.ts';
import { IMPORT_FACT } from '../../../../core/src/import/import-types.ts';
import type { ImportBlock, ImportedItem } from '../../../../core/src/import/import-types.ts';
import { fingerprint } from './import-ledger.ts';
import type { ImportedPart } from './import-ledger.ts';

type CanSee = (node: GNode, chain: GNode[]) => boolean;

/** An item as it stands in the notes. */
export class StoredItem {
  readonly block: GNode;
  readonly page: GNode;
  readonly #canSee: CanSee;
  readonly #children = new Map<number, GNode[]>();

  constructor(block: GNode, page: GNode, { blocks, canSee }: { blocks: readonly GNode[]; canSee: CanSee }) {
    this.block = block;
    this.page = page;
    this.#canSee = canSee;

    for (const node of [...blocks].sort(compareByOrder)) {
      if (node.parentId === null || node.createdFromProperty !== null) continue;

      const siblings = this.#children.get(node.parentId);
      if (siblings) siblings.push(node);
      else this.#children.set(node.parentId, [node]);
    }
  }

  get uuid(): string {
    return (this.block.uuid as string).toLowerCase();
  }

  /** The last of "Date: …" and "People: …", which stand first. */
  get lastFact(): GNode | undefined {
    return this.#under(this.block).filter(isFact).at(-1);
  }

  /** False when the item, or anything under it, is hidden from this caller. */
  get isReadable(): boolean {
    return this.#isReadable(this.block, [this.page]);
  }

  /**
   * The blocks right under the item, each with a fingerprint of its words and of what is under it. One with
   * something hidden is left out: comparing it would tell what it says, and it must not be removed.
   */
  get parts(): ImportedPart[] {
    return this.#under(this.block)
      .filter((node) => !isFact(node) && this.#isReadable(node, [this.block, this.page]))
      .map((node) => ({ uuid: (node.uuid as string).toLowerCase(), fingerprint: fingerprint(this.#text(node)) }));
  }

  /** Only imported sections, never earlier summaries or unrelated notes added alongside them. */
  transcript(ids: Set<string>): { uuid: string; text: string }[] {
    if (!ids.size || !this.#canSee(this.block, [this.page])) return [];

    return this.#under(this.block).flatMap((node) => {
      const uuid = node.uuid?.toLowerCase();
      if (!uuid || (!ids.has(uuid) && !isFact(node))) return [];
      if (!this.#isReadable(node, [this.block, this.page])) return [];

      return this.#lines(node);
    });
  }

  #lines(node: GNode): { uuid: string; text: string }[] {
    const line = node.uuid ? [{ uuid: node.uuid.toLowerCase(), text: node.title }] : [];
    return line.concat(this.#under(node).flatMap((child) => this.#lines(child)));
  }

  #isReadable(node: GNode, chain: GNode[]): boolean {
    return this.#canSee(node, chain) && this.#under(node).every((child) => this.#isReadable(child, [node, ...chain]));
  }

  #under(node: GNode): GNode[] {
    return this.#children.get(node.id) ?? [];
  }

  #text(node: GNode): string {
    return sectionText({ text: node.title, code: { language: '' }, children: this.#blocksUnder(node) });
  }

  #blocksUnder(node: GNode): ImportBlock[] {
    return this.#under(node).map((child) => ({
      ...{ text: child.title, code: { language: '' }, children: this.#blocksUnder(child) },
    }));
  }
}

function isFact({ title }: GNode): boolean {
  return Object.values(IMPORT_FACT).some((label) => title.startsWith(`${label}: `));
}

/** New parts that stand next to each other, and the block they go after. Null: at the start. */
export type Addition = { after: string | null; sections: ImportBlock[] };
export type ImportChanges = { additions: Addition[]; removals: string[] };

/**
 * What a file imported again changes. Parts that are in both stay where they are. A part that is gone from
 * the file is removed only if the import wrote it and nobody changed it since.
 */
export function changesTo(
  stored: StoredItem,
  { sections }: ImportedItem,
  known: readonly ImportedPart[] | null,
): ImportChanges {
  const current = stored.parts;
  const kept = new Set<string>();
  const additions: Addition[] = [];
  let position = 0;
  let after: string | null = null;

  for (const section of sections) {
    const wanted = fingerprint(sectionText(section));
    const index = current.findIndex((part, partIndex) => partIndex >= position && part.fingerprint === wanted);

    if (index !== -1) {
      after = (current[index] as ImportedPart).uuid;
      kept.add(after);
      position = index + 1;
    } else if (additions.at(-1)?.after === after && additions.length > 0) {
      additions.at(-1)?.sections.push(section);
    } else {
      additions.push({ after, sections: [section] });
    }
  }

  const ours = new Map((known ?? []).map((part) => [part.uuid, part.fingerprint]));
  const removals = current.filter((part) => !kept.has(part.uuid) && ours.get(part.uuid) === part.fingerprint);
  return { additions, removals: removals.map(({ uuid }) => uuid) };
}
