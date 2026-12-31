import type { GNode } from '../../graph/graph-entities/index.ts';
import { ToolInputError } from '../tool-contracts/index.ts';
import type { ApplyOpts } from './types.ts';
import type { GraphWriter } from './graph-writer.ts';
import type { NoteEntry, VisibleNotes } from './visible-notes.ts';

/** Logseq saves typed words about half a second after the last key. */
const TYPING_SAVED_MS = 1_000;
/** A change that nobody clicked waits this long for you to leave the note. */
const MAX_TYPING_WAITS = 20;

/** A note is no longer what its card showed, so the change would overwrite something newer. */
export class OutdatedChange extends Error {
  readonly uuids: readonly string[];
  constructor(uuids: readonly string[], reason = 'you changed this note after the card was made') {
    super(reason);
    this.uuids = uuids;
  }
}

/** The notes as they are now, with their privacy checked again. One that is gone or hidden now counts as changed. */
export async function currentNotes(notes: VisibleNotes, uuids: readonly string[]): Promise<NoteEntry[]> {
  try {
    return await notes.blocks(uuids);
  } catch (error) {
    if (error instanceof ToolInputError) throw new OutdatedChange(uuids, 'this note was deleted, moved or hidden');

    throw error;
  }
}

/** The values of one property, in an order that doesn't depend on the read. */
export function propertyText(node: GNode, ident: string): string {
  const values = node.properties.find((property) => property.info.ident === ident)?.values ?? [];
  return JSON.stringify(values.map((value) => value.raw).toSorted());
}

const pause = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));

/**
 * Words typed in the last half second are not in the graph yet, so no check can see them. With the cursor in one of
 * these notes, this waits until they are saved. An unreviewed change also waits until the cursor has left.
 */
export async function waitWhileTyping(
  { dependencies }: GraphWriter,
  uuids: readonly string[],
  { isUnreviewed, signal }: ApplyOpts,
): Promise<void> {
  const isTypingThere = async (): Promise<boolean> => {
    const editing = await dependencies.editorActions?.editingBlock();
    return editing !== undefined && editing !== null && uuids.includes(editing);
  };

  for (let waits = 0; await isTypingThere(); waits += 1) {
    if (signal?.aborted) return;
    if (waits === MAX_TYPING_WAITS) throw new OutdatedChange(uuids, 'you are writing in this note');

    await pause(TYPING_SAVED_MS);
    if (!isUnreviewed) return;
  }
}
