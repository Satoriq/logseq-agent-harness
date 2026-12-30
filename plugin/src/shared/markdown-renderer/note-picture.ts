import { createButton } from '../dom/buttons.ts';
import { createElement, updateElement } from '../dom/element.ts';
import { MARKDOWN_CLASS, MARKDOWN_TEXT } from './markdown-renderer-constants.ts';
import { openPictureViewer } from './picture-viewer.ts';
import type { RenderContext } from './types.ts';

/** Logseq serves a graph's own files from these. Anything else could send a request out of the computer. */
const LOCAL_PICTURE_PROTOCOLS: ReadonlySet<string> = new Set(['assets:', 'blob:']);

export type PictureOptions = {
  /** What Logseq gave for this block, never text from a model. */
  url: string;
  description: string;
  className: string;
  /** The file is gone or is no picture. */
  onError?: () => void;
};

function isLocalPicture(url: string): boolean {
  try {
    return LOCAL_PICTURE_PROTOCOLS.has(new URL(url).protocol);
  } catch {
    return false;
  }
}

/** A preview of a picture from the notes that opens it full screen, or null when its address is not a file of the graph. */
export function pictureButton(doc: Document, options: PictureOptions): HTMLButtonElement | null {
  const { url, description, className, onError } = options;
  if (!isLocalPicture(url)) return null;

  const image = createElement(doc, 'img', { attributes: { alt: description, loading: 'lazy', src: url } });
  const button = createButton(doc, {
    className,
    title: MARKDOWN_TEXT.openPicture(description),
    content: [image],
    onClick: () => openPictureViewer(button, { url, description }),
  });
  image.addEventListener(
    'error',
    () => {
      button.remove();
      onError?.();
    },
    { once: true },
  );
  return button;
}

export type NotePicture = { uuid: string; description: string; citation: HTMLElement };

/** `![description](uuid)`: words at first, and the picture above them once Logseq has found its file. */
export function notePicture({ doc, editor }: RenderContext, { uuid, description, citation }: NotePicture): HTMLElement {
  const missingText = MARKDOWN_TEXT.image(description);
  const caption = createElement(doc, 'span', { text: missingText });
  const root = createElement(doc, 'span', {
    className: MARKDOWN_CLASS.picture,
    children: [createElement(doc, 'span', { className: MARKDOWN_CLASS.muted, children: [caption, citation] })],
  });

  const showPicture = async (): Promise<void> => {
    const url = (await editor.citedBlock?.(uuid))?.pictureUrl;
    if (url === undefined) return;

    const button = pictureButton(doc, {
      ...{ url, description },
      className: MARKDOWN_CLASS.pictureButton,
      onError: () => updateElement(caption, { text: missingText }),
    });
    if (!button) return;

    root.prepend(button);
    updateElement(caption, { text: description });
  };

  // Without an answer from Logseq, the words stay.
  void showPicture().catch(() => undefined);
  return root;
}
