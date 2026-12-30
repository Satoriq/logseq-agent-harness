import type { EditorPort } from '../../contracts/plugin-contracts.ts';

export type CitedBlock = { number: number; uuid: string };

/** The blocks an answer cites, numbered in the order it first names them, like footnotes. */
export class CitedBlocks {
  readonly #numbers = new Map<string, number>();

  numberOf(uuid: string): number {
    const key = uuid.toLowerCase();
    const number = this.#numbers.get(key) ?? this.#numbers.size + 1;
    this.#numbers.set(key, number);
    return number;
  }

  get list(): CitedBlock[] {
    return [...this.#numbers].map(([uuid, number]) => ({ uuid, number }));
  }
}

/** A nested block opens inside the block above it, so its context is in view, and is selected there. Never the whole page. */
export async function openCitedBlock(editor: EditorPort, uuid: string): Promise<void> {
  const place = await editor.citedBlock?.(uuid).catch(() => null);
  if (place && place.openUuid !== uuid) editor.openBlock(place.openUuid, uuid);
  else editor.openBlock(uuid);
}
