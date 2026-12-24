import type { EditorPort } from '../../contracts/plugin-contracts';
import type { CitedBlocks } from './cited-blocks';

export type RenderContext = {
  doc: Document;
  editor: EditorPort;
  /** Collects the blocks this text cites. Without it, the text is numbered by itself. */
  cited?: CitedBlocks | undefined;
  sources?: readonly { uuid: string; label: string }[] | undefined;
};
