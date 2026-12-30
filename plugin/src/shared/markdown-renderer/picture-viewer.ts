import { createButton } from '../dom/buttons.ts';
import { createElement, DOM_ATTRIBUTE } from '../dom/element.ts';
import { PANEL_ROOT_SELECTOR } from '../dom/panel-root-constants.ts';
import { icon } from '../icon-library/index.ts';
import { MODAL_CLOSE_ICON_PX } from '../modal-dialog/modal-dialog-constants.ts';
import { MARKDOWN_CLASS, MARKDOWN_TEXT } from './markdown-renderer-constants.ts';

export type ViewedPicture = { url: string; description: string };

/**
 * Shows a picture over the whole window. A native modal dialog is drawn above everything, so the panel's
 * own size does not limit it. Escape or a click anywhere closes it, and the focus goes back to `opener`.
 */
export function openPictureViewer(opener: HTMLElement, { url, description }: ViewedPicture): void {
  const doc = opener.ownerDocument;
  const dialog = createElement(doc, 'dialog', {
    className: MARKDOWN_CLASS.viewer,
    attributes: { [DOM_ATTRIBUTE.ariaLabel]: description || MARKDOWN_TEXT.picture },
    children: [
      createElement(doc, 'img', { attributes: { alt: description, src: url } }),
      description !== '' && createElement(doc, 'p', { text: description }),
      createButton(doc, {
        className: MARKDOWN_CLASS.viewerClose,
        title: MARKDOWN_TEXT.closePicture,
        icon: icon(doc, 'close', MODAL_CLOSE_ICON_PX),
        stopsPropagation: true,
        onClick: () => dialog.close(),
      }),
    ],
  });
  dialog.addEventListener('click', () => dialog.close());
  // Logseq and the panel have shortcuts of their own for the same keys.
  dialog.addEventListener('keydown', (event) => event.stopPropagation());
  dialog.addEventListener('close', () => dialog.remove(), { once: true });
  (opener.closest(PANEL_ROOT_SELECTOR) ?? doc.body).append(dialog);
  dialog.showModal();
}
