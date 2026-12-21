import { createElement, DOM_ATTRIBUTE, setAttributes } from '../dom/element.ts';
import { createSvgElement, SVG_NAMESPACE } from '../dom/svg.ts';
import { DRAWING_LIMIT, MARKDOWN_CLASS, MARKDOWN_TEXT } from './markdown-renderer-constants.ts';

// Rebuild a small set of drawing primitives. Never adopt parsed nodes, styles, IDs or links.
const SHAPES = new Set([
  'g',
  'path',
  'rect',
  'circle',
  'ellipse',
  'line',
  'polygon',
  'polyline',
  'text',
  'title',
  'desc',
]);
const DIMENSIONS = new Set([
  'viewBox',
  'width',
  'height',
  'x',
  'y',
  'x1',
  'y1',
  'x2',
  'y2',
  'cx',
  'cy',
  'r',
  'rx',
  'ry',
  'points',
  'stroke-width',
  'stroke-dasharray',
  'opacity',
  'fill-opacity',
  'stroke-opacity',
  'font-size',
]);

const KEYWORD_ATTRIBUTES = [
  'stroke-linecap',
  'stroke-linejoin',
  'fill-rule',
  'text-anchor',
  'font-weight',
  'font-family',
];

const NUMBERS = /^[0-9eE+.,%\s-]+$/;
const COLOR = /^(?:#[0-9a-f]{3,8}|[a-z]+)$/i;
const PATH_DATA = /^[MmZzLlHhVvCcSsQqTtAa0-9eE+.,\s-]+$/;
const TRANSFORM = /^(?:(?:translate|scale|rotate|matrix)\([0-9eE+.,\s-]+\)\s*)+$/;
const KEYWORD = /^[a-z0-9 -]+$/i;
/** Declarations, processing instructions and entities other than XML's own five. */
const UNSAFE_XML = /<!|<\?|&(?!(?:amp|lt|gt|quot|apos);)/;

const ELEMENT_NODE = 1;
const TEXT_NODE = 3;

/** What each allowed attribute's value may look like. An attribute that is not here rejects the drawing. */
const VALUE_PATTERNS: ReadonlyMap<string, RegExp> = new Map([
  ...Array.from(DIMENSIONS, (name) => [name, NUMBERS] as const),
  ...KEYWORD_ATTRIBUTES.map((name) => [name, KEYWORD] as const),
  ['fill', COLOR],
  ['stroke', COLOR],
  ['d', PATH_DATA],
  ['transform', TRANSFORM],
]);

/** The element's attributes, or null when one is not allowed. */
function safeAttributes(node: Element, isRoot: boolean): Record<string, string> | null {
  const attributes: Record<string, string> = {};

  for (const { name, value } of Array.from(node.attributes)) {
    if (isRoot && name === 'xmlns' && value === SVG_NAMESPACE) continue;
    if (!VALUE_PATTERNS.get(name)?.test(value)) return null;

    attributes[name] = value;
  }

  return attributes;
}

/** Copies text and allowed elements. Null for a comment, an unknown element or anything else. */
function copyNode(doc: Document, node: Node, depth: number): Node | null {
  if (node.nodeType === TEXT_NODE) return doc.createTextNode(node.textContent ?? '');
  if (node.nodeType !== ELEMENT_NODE || !SHAPES.has((node as Element).tagName)) return null;

  return copyElement(doc, node as Element, depth);
}

function copyElement(doc: Document, node: Element, depth: number): SVGElement | null {
  const attributes = safeAttributes(node, depth === 0);
  if (depth > DRAWING_LIMIT.depth || !attributes) return null;

  const children: Node[] = [];

  for (const child of Array.from(node.childNodes)) {
    const copy = copyNode(doc, child, depth + 1);
    if (!copy) return null;

    children.push(copy);
  }

  return createSvgElement(doc, node.tagName as keyof SVGElementTagNameMap, { attributes, children });
}

export function staticDrawing(doc: Document, source: string): HTMLElement | null {
  if (source.length > DRAWING_LIMIT.chars || UNSAFE_XML.test(source)) return null;

  const root = new DOMParser().parseFromString(source, 'application/xml').documentElement;
  if (root.tagName !== 'svg' || root.getElementsByTagName('*').length > DRAWING_LIMIT.elements) return null;

  const drawing = copyElement(doc, root, 0);
  if (!drawing || drawing.children.length === 0) return null;

  const title = drawing.querySelector('title')?.textContent ?? '';
  setAttributes(drawing, {
    [DOM_ATTRIBUTE.role]: 'img',
    [DOM_ATTRIBUTE.ariaLabel]: title === '' ? MARKDOWN_TEXT.drawing : title,
  });
  return createElement(doc, 'div', { className: MARKDOWN_CLASS.drawing, children: [drawing] });
}
