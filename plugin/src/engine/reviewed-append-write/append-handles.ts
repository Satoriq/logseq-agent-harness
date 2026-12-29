import type { GNode } from '../../../../core/src/graph/graph-entities.ts';
import { isUuid } from '../../../../core/src/shared/guards.ts';
import { ToolInputError } from '../tool-runner/index.ts';

/** b2, or the whole mark [ref:b2], which small models sometimes copy. */
const BLOCK_REFERENCE_LABEL = /^(?:\[?ref:)?(b[1-9][0-9]{0,3})\]?$/u;

const REFERENCE_UNAVAILABLE =
  'That block reference is unavailable in this turn. Read the page again with get_page and use the [ref:...] of the block.';

type AppendTurnHandles = { byRef: Map<string, string>; byUuid: Map<string, string> };

const MAX_APPEND_HANDLE_TURNS = 200;

const MAX_APPEND_HANDLES_PER_TURN = 500;

/** Opaque in-memory block handles for one local model turn. */
export class PluginEngineAppendHandleStore {
  #turns = new Map<string, AppendTurnHandles>();

  bind(chatId: string, turnId: string, node: GNode): string {
    if (!node.uuid || !isUuid(node.uuid)) {
      throw new ToolInputError('This visible block cannot be used as an append target.');
    }

    const key = this.#turnKey(chatId, turnId);
    let handles = this.#turns.get(key);

    if (!handles) {
      if (this.#turns.size >= MAX_APPEND_HANDLE_TURNS) this.#turns.delete(this.#turns.keys().next().value as string);

      handles = { byRef: new Map(), byUuid: new Map() };
      this.#turns.set(key, handles);
    }

    const uuid = node.uuid.toLowerCase();
    const existing = handles.byUuid.get(uuid);
    if (existing) return existing;

    if (handles.byRef.size >= MAX_APPEND_HANDLES_PER_TURN) {
      throw new ToolInputError('Too many append targets were read in this turn.');
    }

    const reference = `b${String(handles.byRef.size + 1)}`;
    handles.byRef.set(reference, uuid);
    handles.byUuid.set(uuid, reference);
    return reference;
  }

  resolve(chatId: string | undefined, turnId: string | undefined, reference: string): string {
    const label = BLOCK_REFERENCE_LABEL.exec(reference.trim())?.[1];
    if (!chatId || !turnId || !label) throw new ToolInputError(REFERENCE_UNAVAILABLE);

    const uuid = this.#turns.get(this.#turnKey(chatId, turnId))?.byRef.get(label);
    if (!uuid) throw new ToolInputError(REFERENCE_UNAVAILABLE);

    return uuid;
  }

  #turnKey(chatId: string, turnId: string): string {
    return `${chatId}:${turnId}`;
  }
}
