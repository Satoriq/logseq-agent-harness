import type { EditorPort } from '../../contracts/plugin-contracts';
import type { CitedBlocks } from './cited-blocks';

export type ImagePreferences = { chatId: string | null; allowInternetImages: boolean };
export type RenderContext = {
  imagePreferences?: ImagePreferences | undefined;
  webImages?: { root: HTMLElement; load: () => void; host: string }[];
  doc: Document;
  streaming?: boolean;
  editor: EditorPort;
  /** Collects the blocks this text cites. Without it, the text is numbered by itself. */
  cited?: CitedBlocks | undefined;
  sources?: readonly { uuid: string; label: string }[] | undefined;
};
