import { labels } from './image-preview-constants.ts';
import { createButton } from '../dom/buttons.ts';
import { createElement } from '../dom/element.ts';
import { MARKDOWN_CLASS, MARKDOWN_TEXT } from './markdown-renderer-constants.ts';
import type { RenderContext } from './types';

function isAllowed(doc: Document, key: string | null) {
  return key && doc.defaultView?.localStorage.getItem(key) === 'yes';
}

export function webPicture(context: RenderContext, url: URL, alt: string): HTMLElement {
  const { doc } = context;
  const root = createElement(doc, 'span', { className: MARKDOWN_CLASS.picture });

  const requestImage = () => {
    if (load.disabled) return;

    load.disabled = true;
    load.textContent = labels.loading;
    const image = createElement(doc, 'img', {
      attributes: { alt, crossorigin: 'anonymous', referrerpolicy: 'no-referrer' },
    });
    image.addEventListener('load', () => load.replaceWith(image), { once: true });
    image.addEventListener(
      'error',
      () => {
        load.disabled = false;
        load.textContent = labels.retry;
      },
      { once: true },
    );
    image.src = url.href;
  };

  const load = createButton(doc, {
    className: MARKDOWN_CLASS.chip,
    label: `Load image from ${url.host}`,
    title: url.href,
    onClick: requestImage,
  });
  root.append(
    createElement(doc, 'span', { text: MARKDOWN_TEXT.image(alt) }),
    load,
    createButton(doc, {
      className: MARKDOWN_CLASS.chip,
      label: labels.browser,
      title: url.href,
      onClick: () => context.editor.openExternal(url.href),
    }),
    createElement(doc, 'span', { className: MARKDOWN_CLASS.url, text: url.href }),
  );
  context.webImages?.push({ root, host: url.host, load: requestImage });
  return root;
}

/** Permissions are local to the panel. Persist only the chat id, never the image addresses. */
export function imageControls({ doc, webImages, imagePreferences }: RenderContext): void {
  if (!webImages) return;

  const first = webImages[0];
  if (!first) return;

  const loadAll = () => webImages.forEach((image) => image.load());
  if (imagePreferences?.allowInternetImages) return loadAll();

  const key = preferenceKey(imagePreferences);
  const controls = createElement(doc, 'span', { className: labels.permissions });
  first.root.prepend(controls);
  const button = (label: string, onClick: () => void) =>
    createButton(doc, { className: MARKDOWN_CLASS.chip, label, onClick });

  const remember = (enabled: boolean) => {
    if (!key) return;

    try {
      const storage = doc.defaultView?.localStorage;
      if (!storage) throw new Error();
      if (enabled) storage.setItem(key, 'yes');
      else storage.removeItem(key);
    } catch {
      controls.textContent = labels.failed;
      return;
    }

    if (enabled) showAllowed();
    else controls.textContent = labels.ask;
  };

  function showAllowed(): void {
    controls.replaceChildren(button('Stop automatic previews for this chat', () => remember(false)));
    loadAll();
  }

  try {
    if (isAllowed(doc, key)) return showAllowed();
  } catch {
    // Disabled storage must never grant permission.
  }

  if (webImages.length > 1) {
    const hosts = [...new Set(webImages.map(({ host }) => host))].join(', ');
    const description = createElement(doc, 'span', { text: `${webImages.length} images from ${hosts}` });
    const allow = button('Allow all in this reply', () => {
      loadAll();
      description.remove();
      allow.remove();
      if (!key) controls.remove();
    });
    controls.append(description, allow);
  }

  if (key) controls.append(button('Always allow for this chat', () => remember(true)));
  if (!controls.childElementCount) controls.remove();
}

function preferenceKey(imagePreferences: RenderContext['imagePreferences']) {
  const key = imagePreferences?.chatId ? `lsai:internet-images:${imagePreferences.chatId}` : null;
  return key;
}
