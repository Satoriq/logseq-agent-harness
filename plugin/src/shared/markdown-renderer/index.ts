import { formula } from './formula.ts';
import { staticDrawing } from './static-drawing.ts';
import { isUuid } from '../../../../core/src/shared/guards.ts';
import { createButton } from '../dom/buttons.ts';
import { updateElement, createElement } from '../dom/element.ts';
import { CitedBlocks, openCitedBlock } from './cited-blocks.ts';
import { MARKDOWN_CLASS, MARKDOWN_LIMIT, MARKDOWN_TEXT } from './markdown-renderer-constants.ts';
import { tableAt } from './markdown-table.ts';
import type { ParsedTable } from './markdown-table.ts';
import { renderMermaid } from './mermaid';
import { notePicture } from './note-picture.ts';
import type { RenderContext } from './types';
import { CARRIAGE_RETURN_LINE_BREAK } from '../../../../core/src/shared/text-patterns.ts';

const TAB = /\t/g;
const DIGIT = /\d/;

/**
 * Safe Markdown renderer for model output.
 *
 * Hard rules (the panel runs with Logseq's own page privileges):
 * - Text only ever goes into text nodes. No innerHTML / outerHTML / insertAdjacentHTML.
 * - No <iframe>, <video>, <audio>, <link>, <script> or <style> is created, ever.
 * - Only load remote images after approval for the image, reply, chat or all chats.
 * - Links are chips that show their full URL and open only on click, in the system browser.
 */

/** `**`, `[[` and `((` all take two characters on each side. */
const DOUBLE_MARK_CHARS = 2;

/** A rendered block and `end`, the index of the first line after it. */
type RenderedBlock = { element: HTMLElement; end: number };

const INLINE_TOKEN =
  /(`[^`\n]+`)|(\*\*[^*\n]+\*\*)|(\*[^*\s][^*\n]*\*|_[^_\s][^_\n]*_)|(!\[[^\]\n]*\]\((?:\(\([0-9a-f-]{36}\)\)|[^)\s]*)\))|(\[\[[^\]\n]{1,300}\]\])|(\(\([0-9a-f-]{36}\)\))|(\[[^\]\n]+\]\([^)\s]+\))|(\[N[1-9]\d*\](?!\())|(\\\(.+?\\\)|\\\[.+?\\\]|\$\$.+?\$\$|(?<![\\$])\$(?![\s$])[^$\n]+?(?<!\s)\$(?![\d$]))|(https?:\/\/[^\s<>()]+)/gi;
const MARKDOWN_LINK = /^\[([^\]]+)\]\(([^)\s]+)\)$/;
/** The description, then the target without the `((…))` that some models put around an id. */
const IMAGE = /^!\[([^\]]*)\]\((?:\(\()?([^()]*)/;
const TRAILING_PUNCTUATION = /[.,;:!?]+$/;
const FENCE = /^\s*```([A-Za-z0-9_-]+)?\s*$/u;
const FENCE_END = /^\s*```/;
const HEADING = /^(#{1,6})\s+(.*)$/;
const LIST_ITEM = /^(\s*)([-*+]|\d+[.)])\s+(.*)$/;
const QUOTE_LINE = /^>\s?/;

function safeHttpUrl(rawUrl: string): string | null {
  try {
    const parsedUrl = new URL(rawUrl);
    return parsedUrl.protocol === 'https:' || parsedUrl.protocol === 'http:' ? parsedUrl.href : null;
  } catch {
    return null;
  }
}

function chip(context: RenderContext, options: { label: string; title: string; onClick: () => void }): HTMLElement {
  return createButton(context.doc, { className: MARKDOWN_CLASS.chip, ...options });
}

function text(context: RenderContext, value: string): Text {
  return context.doc.createTextNode(value);
}

/** A numbered reference to one block, as in an encyclopedia. The same block keeps its number. */
function citationChip({ doc, editor, cited }: RenderContext, uuid: string, title: string): HTMLElement {
  const target = uuid.toLowerCase();
  return createButton(doc, {
    className: MARKDOWN_CLASS.citation,
    label: MARKDOWN_TEXT.citation(cited?.numberOf(target) ?? 1),
    title,
    onClick: () => void openCitedBlock(editor, target),
  });
}

/** `[[Page]]` opens the page; `((uuid))` and `[[uuid]]` cite the block. */
function referenceChip(context: RenderContext, reference: string): HTMLElement {
  if (isUuid(reference)) return citationChip(context, reference, MARKDOWN_TEXT.openCited);

  return chip(context, {
    label: reference,
    title: MARKDOWN_TEXT.openPage(reference),
    onClick: () => context.editor.openPage(reference),
  });
}

/** `[label](url)`: a chip plus the full URL in plain sight. Anything but http(s) stays plain text. */
function markdownLink(context: RenderContext, token: string): Node[] {
  const [, label = token, rawUrl] = MARKDOWN_LINK.exec(token) ?? [];
  const url = rawUrl ? safeHttpUrl(rawUrl) : null;
  if (!url) return [text(context, token)];

  return [
    chip(context, {
      label: MARKDOWN_TEXT.linkChip(label),
      title: url,
      onClick: () => context.editor.openExternal(url),
    }),
    createElement(context.doc, 'span', { className: MARKDOWN_CLASS.url, text: MARKDOWN_TEXT.linkUrl(url) }),
  ];
}

/** A bare URL; sentence punctuation right after it stays text. */
function bareUrl(context: RenderContext, token: string): Node[] {
  const trimmed = token.replace(TRAILING_PUNCTUATION, '');
  const url = safeHttpUrl(trimmed);
  const link = url
    ? chip(context, {
        label: trimmed,
        title: MARKDOWN_TEXT.openUrl(url),
        onClick: () => context.editor.openExternal(url),
      })
    : text(context, trimmed);
  return trimmed.length < token.length ? [link, text(context, token.slice(trimmed.length))] : [link];
}

function nestedInline(context: RenderContext, tag: 'strong' | 'em', content: string): HTMLElement {
  const element = createElement(context.doc, tag);
  renderInline(context, content, element);
  return element;
}

function noteCitation(context: RenderContext, token: string): Node[] {
  const source = context.sources?.[Number(token.slice(DOUBLE_MARK_CHARS, -1)) - 1];
  if (!source || !isUuid(source.uuid)) return [text(context, token)];

  return [citationChip(context, source.uuid, source.label || MARKDOWN_TEXT.openCited)];
}

function webPicture(context: RenderContext, url: URL, alt: string): HTMLElement {
  const { doc } = context;
  const root = createElement(doc, 'span', { className: MARKDOWN_CLASS.picture });
  const requestImage = () => {
    if (load.disabled) return;
    load.disabled = true;
    load.textContent = 'Loading image…';
    const image = createElement(doc, 'img', {
      attributes: { alt, crossorigin: 'anonymous', referrerpolicy: 'no-referrer' },
    });
    image.addEventListener('load', () => load.replaceWith(image), { once: true });
    image.addEventListener(
      'error',
      () => {
        load.disabled = false;
        load.textContent = 'Image unavailable · Retry';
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
    chip(context, {
      label: 'Open in browser ↗',
      title: url.href,
      onClick: () => context.editor.openExternal(url.href),
    }),
    createElement(doc, 'span', { className: MARKDOWN_CLASS.url, text: url.href }),
  );
  context.webImages?.push({ root, host: url.host, load: requestImage });
  return root;
}

/** Permissions are local to the panel. Persist only the chat id, never the image addresses. */
function imageControls({ doc, webImages, imagePreferences }: RenderContext): void {
  const first = webImages?.[0];
  if (!first || !webImages) return;
  const loadAll = () => webImages.forEach((image) => image.load());
  if (imagePreferences?.allowInternetImages) return loadAll();

  const key = imagePreferences?.chatId ? `lsai:internet-images:${imagePreferences.chatId}` : null;
  const controls = createElement(doc, 'span', { className: 'lsai-image-permissions' });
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
      controls.textContent = 'Could not save the image preference for this chat.';
      return;
    }
    if (enabled) showAllowed();
    else controls.textContent = 'Future previews in this chat will ask first.';
  };
  function showAllowed(): void {
    controls.replaceChildren(button('Stop automatic previews for this chat', () => remember(false)));
    loadAll();
  }
  try {
    if (key && doc.defaultView?.localStorage.getItem(key) === 'yes') return showAllowed();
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

function imageNodes(context: RenderContext, token: string): Node[] {
  const [, alt = '', target = ''] = IMAGE.exec(token) ?? [];

  if (isUuid(target) && !context.streaming) {
    const citation = citationChip(context, target, MARKDOWN_TEXT.openCited);
    return [notePicture(context, { uuid: target.toLowerCase(), description: alt, citation })];
  }

  if (!context.streaming && /^https:\/\//i.test(target) && URL.canParse(target)) {
    const url = new URL(target);
    if (!url.username && !url.password) return [webPicture(context, url, alt)];
  }

  return [createElement(context.doc, 'span', { className: MARKDOWN_CLASS.muted, text: MARKDOWN_TEXT.image(alt) })];
}

/** The nodes for one inline token; the capture group that matched says which kind it is. */
function inlineToken(context: RenderContext, match: RegExpMatchArray): Node[] {
  const [token, code, strong, emphasis, image, pageReference, blockReference, link, citation, math] = match;
  if (code) return [createElement(context.doc, 'code', { className: MARKDOWN_CLASS.code, text: token.slice(1, -1) })];
  if (strong) return [nestedInline(context, 'strong', token.slice(DOUBLE_MARK_CHARS, -DOUBLE_MARK_CHARS))];
  if (emphasis) return [nestedInline(context, 'em', token.slice(1, -1))];

  if (image) return imageNodes(context, token);

  if (pageReference || blockReference) {
    return [referenceChip(context, token.slice(DOUBLE_MARK_CHARS, -DOUBLE_MARK_CHARS))];
  }

  if (link) return markdownLink(context, token);

  if (citation) return noteCitation(context, token);

  if (math) {
    const display = token.startsWith('\\[') || token.startsWith('$$');
    const size = display || token.startsWith('\\(') ? 2 : 1;
    return [formula(context.doc, token.slice(size, -size), display) ?? text(context, token)];
  }

  return bareUrl(context, token);
}

/** Inline Markdown: `code`, **bold**, *italic*, [[refs]], [text](url), ![img](url), bare URLs. */
export function renderInline(context: RenderContext, source: string, destination: Node): void {
  let lastTokenEnd = 0;

  for (const match of source.matchAll(INLINE_TOKEN)) {
    const tokenStart = match.index;
    if (tokenStart > lastTokenEnd) destination.appendChild(text(context, source.slice(lastTokenEnd, tokenStart)));

    for (const node of inlineToken(context, match)) destination.appendChild(node);
    lastTokenEnd = tokenStart + match[0].length;
  }

  if (lastTokenEnd < source.length) destination.appendChild(text(context, source.slice(lastTokenEnd)));
}

function inlineElement<K extends keyof HTMLElementTagNameMap>(
  context: RenderContext,
  tag: K,
  source: string,
): HTMLElementTagNameMap[K] {
  const element = createElement(context.doc, tag);
  renderInline(context, source, element);
  return element;
}

type TableCellContent = { source: string; alignment: string | null };

function tableCell(context: RenderContext, tag: 'th' | 'td', { source, alignment }: TableCellContent): HTMLElement {
  const cell = inlineElement(context, tag, source);
  if (tag === 'th') cell.scope = 'col';
  if (alignment) cell.style.textAlign = alignment;

  return cell;
}

function renderTable(context: RenderContext, table: ParsedTable): HTMLElement {
  const { doc } = context;
  const tableRow = (tag: 'th' | 'td', cells: readonly string[]): HTMLElement =>
    createElement(doc, 'tr', {
      children: cells.map((source, index) =>
        tableCell(context, tag, { source, alignment: table.alignments[index] ?? null }),
      ),
    });
  const headRow = tableRow('th', table.headings);
  const bodyRows = table.rows.map((row) => tableRow('td', row));
  return createElement(doc, 'div', {
    className: MARKDOWN_CLASS.tableWrap,
    children: [
      createElement(doc, 'table', {
        className: MARKDOWN_CLASS.table,
        children: [
          createElement(doc, 'thead', { children: [headRow] }),
          createElement(doc, 'tbody', { children: bodyRows }),
        ],
      }),
    ],
  });
}

function codeBlock(context: RenderContext, source: string): HTMLElement {
  return createElement(context.doc, 'pre', {
    className: MARKDOWN_CLASS.pre,
    children: [createElement(context.doc, 'code', { text: source })],
  });
}

function sourceFallback(context: RenderContext, title: string, source: string): HTMLElement {
  return createElement(context.doc, 'div', {
    className: MARKDOWN_CLASS.mermaidFallback,
    children: [
      createElement(context.doc, 'div', {
        className: MARKDOWN_CLASS.mermaidFallbackTitle,
        text: title,
      }),
      codeBlock(context, source),
    ],
  });
}

/** A fenced block; an unclosed fence runs to the end. Mermaid becomes a diagram when its type is supported. */
function fencedBlock(context: RenderContext, lines: readonly string[], start: number): RenderedBlock | null {
  const fence = FENCE.exec(lines[start] ?? '');
  if (!fence) return null;

  let closing = start + 1;
  while (closing < lines.length && !FENCE_END.test(lines[closing] ?? '')) closing += 1;
  const source = lines.slice(start + 1, closing).join('\n');
  const end = Math.min(closing + 1, lines.length);
  const language = (fence[1] ?? '').toLowerCase();

  if (context.streaming && closing === lines.length) return { element: codeBlock(context, source), end };

  // A drawing is only drawn once its fence is closed, so half of one never shows while it streams.
  const drawing = language === 'svg' && closing < lines.length ? staticDrawing(context.doc, source) : null;
  if (drawing) return { element: drawing, end };

  return { element: sourceBlock(context, language, source), end };
}

function sourceBlock(context: RenderContext, language: string, source: string): HTMLElement {
  if (language === 'mermaid') {
    return renderMermaid(context, source) ?? sourceFallback(context, MARKDOWN_TEXT.mermaidUnsupported, source);
  }

  return codeBlock(context, source);
}

function headingBlock(context: RenderContext, lines: readonly string[], start: number): RenderedBlock | null {
  const heading = HEADING.exec(lines[start] ?? '');
  if (!heading) return null;

  const level = Math.min(
    MARKDOWN_LIMIT.maxHeadingLevel,
    (heading[1] ?? '#').length + MARKDOWN_LIMIT.headingLevelOffset,
  );
  const element = inlineElement(context, `h${level}` as 'h3', heading[2] ?? '');
  updateElement(element, { className: MARKDOWN_CLASS.heading });
  return { element, end: start + 1 };
}

function listItem(context: RenderContext, item: RegExpExecArray): HTMLElement {
  const [, leadingSpace = '', , itemText = ''] = item;
  const element = inlineElement(context, 'li', itemText);
  const indent = leadingSpace.replace(TAB, ' '.repeat(MARKDOWN_LIMIT.spacesPerListLevel)).length;
  const depth = Math.min(Math.floor(indent / MARKDOWN_LIMIT.spacesPerListLevel), MARKDOWN_LIMIT.maxListDepth);
  if (depth > 0) element.style.marginLeft = `${depth * MARKDOWN_LIMIT.listIndentEm}em`;

  return element;
}

/** Consecutive list lines form one list, numbered when the first item is. Indentation shows nesting. */
function listBlock(context: RenderContext, lines: readonly string[], start: number): RenderedBlock | null {
  const first = LIST_ITEM.exec(lines[start] ?? '');
  if (!first) return null;

  const items: HTMLElement[] = [];
  let end = start;

  for (let item: RegExpExecArray | null = first; item; item = LIST_ITEM.exec(lines[end] ?? '')) {
    items.push(listItem(context, item));
    end += 1;
  }

  const tag = DIGIT.test(first[2] ?? '') ? 'ol' : 'ul';
  return { element: createElement(context.doc, tag, { className: MARKDOWN_CLASS.list, children: items }), end };
}

function quoteBlock(context: RenderContext, lines: readonly string[], start: number): RenderedBlock | null {
  let end = start;
  const quoteLines: HTMLElement[] = [];

  while (end < lines.length && QUOTE_LINE.test(lines[end] ?? '')) {
    quoteLines.push(inlineElement(context, 'div', (lines[end] ?? '').replace(QUOTE_LINE, '')));
    end += 1;
  }

  if (quoteLines.length === 0) return null;

  return {
    element: createElement(context.doc, 'blockquote', { className: MARKDOWN_CLASS.quote, children: quoteLines }),
    end,
  };
}

function tableBlock(context: RenderContext, lines: readonly string[], start: number): RenderedBlock | null {
  const table = tableAt(lines, start);
  return table ? { element: renderTable(context, table), end: table.end } : null;
}

/** Display math may span several lines within a paragraph. */
function mathBlock(context: RenderContext, lines: readonly string[], start: number): RenderedBlock | null {
  const first = lines[start]?.trim() ?? '';
  const close = first.startsWith('\\[') ? '\\]' : first.startsWith('$$') ? '$$' : null;
  if (!close) return null;

  let source = first.slice(2);
  let end = start + 1;
  while (!source.includes(close)) {
    const next = lines[end]?.trim();
    if (!next || FENCE.test(next) || source.length > 4096) return null;
    source += '\n' + next;
    end++;
  }
  if (!source.endsWith(close) || source.indexOf(close) !== source.length - 2) return null;

  const math = formula(context.doc, source.slice(0, -2), true);
  const element = createElement(context.doc, 'div', { className: 'lsai-formula' });
  if (math) element.append(math);
  else element.textContent = lines.slice(start, end).join('\n');
  return { element, end };
}

/** Tried in order at each line; plain text that matches none becomes part of a paragraph. */
const BLOCK_READERS = [fencedBlock, mathBlock, tableBlock, headingBlock, listBlock, quoteBlock] as const;

function paragraph(context: RenderContext, paragraphLines: readonly string[]): HTMLElement {
  const element = createElement(context.doc, 'p');
  paragraphLines.forEach((line, index) => {
    if (index > 0) element.appendChild(createElement(context.doc, 'br'));

    renderInline(context, line, element);
  });
  return element;
}

/** Block Markdown: paragraphs, headings, lists, quotes, fenced code, tables and safe Mermaid previews. */
export function renderMarkdown(options: RenderContext, markdown: string): DocumentFragment {
  const context = { ...options, webImages: [], cited: options.cited ?? new CitedBlocks() };
  const fragment = context.doc.createDocumentFragment();
  const lines = markdown.replace(CARRIAGE_RETURN_LINE_BREAK, '\n').split('\n');
  let paragraphLines: string[] = [];

  const flushParagraph = (): void => {
    if (paragraphLines.length > 0) fragment.appendChild(paragraph(context, paragraphLines));

    paragraphLines = [];
  };

  let lineIndex = 0;

  while (lineIndex < lines.length) {
    const start = lineIndex;
    const block = BLOCK_READERS.reduce<RenderedBlock | null>(
      (found, read) => found ?? read(context, lines, start),
      null,
    );
    const line = lines[lineIndex] ?? '';

    if (block) {
      flushParagraph();
      fragment.appendChild(block.element);
      lineIndex = block.end;
    } else {
      if (line.trim() === '') flushParagraph();
      else paragraphLines.push(line);

      lineIndex += 1;
    }
  }

  flushParagraph();
  imageControls(context);
  return fragment;
}

/** Blank lines outside fences and complete closing lines seal the preceding Markdown. */
function stableEnd(text: string): number {
  let fenced = false;
  let end = 0;
  let start = 0;
  for (let newline = text.indexOf('\n'); newline >= 0; newline = text.indexOf('\n', start)) {
    const line = text.slice(start, newline);
    start = newline + 1;
    if (fenced) {
      if (!FENCE_END.test(line)) continue;
      fenced = false;
      end = start;
    } else if (FENCE.test(line)) fenced = true;
    else if (!line.trim()) end = start;
  }
  return end;
}

/** Keep completed sections mounted. Only the unfinished tail can change shape with each delta. */
export class MarkdownStream {
  #tail = '';
  #stableChildren = 0;
  readonly #cited = new CitedBlocks();

  append(body: HTMLElement, options: RenderContext, delta: string): void {
    this.#tail += delta;
    while (body.childElementCount > this.#stableChildren) body.lastElementChild?.remove();

    const context = { ...options, streaming: true };
    const end = stableEnd(this.#tail);
    if (end) {
      body.append(renderMarkdown({ ...context, cited: this.#cited }, this.#tail.slice(0, end)));
      this.#stableChildren = body.childElementCount;
      this.#tail = this.#tail.slice(end);
    }
    if (!this.#tail) return;

    // A partial reference can still change, so its number is provisional.
    const cited = new CitedBlocks();
    for (const block of this.#cited.list) cited.numberOf(block.uuid);
    body.append(renderMarkdown({ ...context, cited }, this.#tail));
  }
}
