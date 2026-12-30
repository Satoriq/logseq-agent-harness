import type { BlockEntity } from '@logseq/libs/dist/LSPlugin';

type BlockReader = {
  checkEditing(): Promise<boolean | string>;
  getCurrentBlock(): Promise<BlockEntity | null>;
  getBlock(uuid: string): Promise<BlockEntity | null>;
  getSelectedBlocks(): Promise<BlockEntity[] | null>;
};

/** Resolve at keydown, before opening the panel changes focus or selection. */
export async function contextBlocks(editor: BlockReader, hovered: string | null): Promise<BlockEntity[]> {
  const editing = await editor.checkEditing();
  let current: BlockEntity | null = null;
  if (typeof editing === 'string') current = await editor.getBlock(editing);
  else if (editing) current = await editor.getCurrentBlock();
  if (current) return [current];

  const pointed = hovered ? await editor.getBlock(hovered) : null;
  if (pointed) return [pointed];

  return (await editor.getSelectedBlocks()) ?? [];
}

export function isContextShortcut(event: KeyboardEvent): boolean {
  return (
    event.metaKey && event.shiftKey && !event.altKey && !event.ctrlKey && event.code === 'KeyV' && !event.isComposing
  );
}
