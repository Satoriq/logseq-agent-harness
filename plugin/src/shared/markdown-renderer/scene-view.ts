import { createButton, flashButtonLabel } from '../dom/buttons.ts';
import { copyText } from '../dom/clipboard.ts';
import { createElement, setAttributes } from '../dom/element.ts';
import type { AttributeValue } from '../dom/element.ts';
import { createSvgElement, SVG_ATTRIBUTE } from '../dom/svg.ts';
import { readDrawio, writeDrawio } from './drawio-scene.ts';
import { readExcalidraw, writeExcalidraw } from './excalidraw-scene.ts';
import { createDiagramFrame, createSvgText, edgeAttributes } from './mermaid-svg.ts';
import type { Point } from './mermaid-svg.ts';
import { COPIED_MS, SCENE_CLASS, SCENE_LAYOUT, SCENE_TEXT } from './scene-constants.ts';
import { centerOf, connectorPath, SCENE_DEFAULT, SCENE_LIMIT, shapesById, textSize } from './scene.ts';
import type { Scene, SceneConnector, SceneShape, SceneStyle } from './scene.ts';

const NO_FILL = 'none';

type Bounds = { left: number; top: number; width: number; height: number };

function boundsOf(scene: Scene): Bounds {
  const byId = shapesById(scene);
  const corners = [
    ...scene.shapes.flatMap(({ x, y, width, height }) => [
      { x, y },
      { x: x + width, y: y + height },
    ]),
    ...scene.connectors.flatMap((connector) => connectorPath(connector, byId)),
  ];
  const [xs, ys] = [corners.map(({ x }) => x), corners.map(({ y }) => y)];
  const { margin } = SCENE_LAYOUT;
  const [left, top] = [Math.min(...xs) - margin, Math.min(...ys) - margin];
  return { left, top, width: Math.max(...xs) + margin - left, height: Math.max(...ys) + margin - top };
}

function paint({ stroke, fill, isDashed }: SceneStyle): Record<string, AttributeValue> {
  return {
    [SVG_ATTRIBUTE.stroke]: stroke,
    [SVG_ATTRIBUTE.fill]: fill ?? NO_FILL,
    [SVG_ATTRIBUTE.strokeWidth]: SCENE_LAYOUT.strokeWidth,
    [SVG_ATTRIBUTE.strokeDasharray]: isDashed ? SCENE_LAYOUT.dashes : null,
  };
}

function pointList(points: readonly Point[]): string {
  return points.map(({ x, y }) => `${x},${y}`).join(' ');
}

function outline(doc: Document, shape: SceneShape): SVGElement | null {
  const { kind, x, y, width, height } = shape;
  const center = centerOf(shape);
  if (kind === 'text') return null;

  if (kind === 'ellipse') {
    const radii = { [SVG_ATTRIBUTE.rx]: width / 2, [SVG_ATTRIBUTE.ry]: height / 2 };
    const place = { [SVG_ATTRIBUTE.cx]: center.x, [SVG_ATTRIBUTE.cy]: center.y };
    return createSvgElement(doc, 'ellipse', { attributes: { ...paint(shape), ...place, ...radii } });
  }

  if (kind === 'diamond') {
    const points = pointList([
      { x: center.x, y },
      { x: x + width, y: center.y },
      { x: center.x, y: y + height },
      { x, y: center.y },
    ]);
    return createSvgElement(doc, 'polygon', { attributes: { ...paint(shape), [SVG_ATTRIBUTE.points]: points } });
  }

  return createSvgElement(doc, 'rect', {
    attributes: {
      ...paint(shape),
      ...{ [SVG_ATTRIBUTE.x]: x, [SVG_ATTRIBUTE.y]: y, [SVG_ATTRIBUTE.width]: width, [SVG_ATTRIBUTE.height]: height },
      [SVG_ATTRIBUTE.rx]: shape.isRounded ? SCENE_LAYOUT.cornerRadius : 0,
    },
  });
}

/** Breaks a label where the user or the width of its shape breaks it. */
export function wrappedLabel({ kind, label, width, fontSize }: SceneShape): string[] {
  const lines = label.split('\n');
  if (kind === 'text') return lines;

  const room = (width - SCENE_LAYOUT.labelPadding) / (fontSize * SCENE_LAYOUT.charWidthRatio);
  const maxChars = Math.max(SCENE_LAYOUT.minCharsPerLine, Math.floor(room));
  return lines.flatMap((line) => wrapWords(line, maxChars));
}

function wrapWords(line: string, maxChars: number): string[] {
  const wrapped: string[] = [];

  for (const word of line.split(' ')) {
    const current = wrapped.at(-1);
    const joined = `${current ?? ''} ${word}`;
    if (current !== undefined && joined.length <= maxChars) wrapped[wrapped.length - 1] = joined;
    else wrapped.push(word);
  }

  return wrapped;
}

type LabelOptions = { lines: readonly string[]; center: Point; fontSize: number; color: string };

function labelText(doc: Document, { lines, center, fontSize, color }: LabelOptions): SVGTextElement {
  const element = createSvgText(doc, lines, { center, className: '', lineHeight: fontSize * SCENE_DEFAULT.lineHeight });
  setAttributes(element, { [SVG_ATTRIBUTE.fontSize]: fontSize, [SVG_ATTRIBUTE.fill]: color });
  return element;
}

function shapeNodes(doc: Document, shape: SceneShape): SVGElement[] {
  const { kind, label, fontSize, stroke } = shape;
  const shapeOutline = outline(doc, shape);
  const color = kind === 'text' ? stroke : SCENE_DEFAULT.stroke;
  return [
    ...(shapeOutline ? [shapeOutline] : []),
    ...(label === '' ? [] : [labelText(doc, { lines: wrappedLabel(shape), center: centerOf(shape), fontSize, color })]),
  ];
}

type ConnectorPlace = { shapes: ReadonlyMap<string, SceneShape>; markerId: string };

function connectorNodes(doc: Document, connector: SceneConnector, { shapes, markerId }: ConnectorPlace): SVGElement[] {
  const path = connectorPath(connector, shapes);
  const { hasStartArrow, hasEndArrow, label, isDashed } = connector;
  const marker = edgeAttributes({ markerId, dashed: false })[SVG_ATTRIBUTE.markerEnd];
  const line = createSvgElement(doc, 'polyline', {
    attributes: {
      ...paint({ ...connector, fill: null, isDashed }),
      [SVG_ATTRIBUTE.points]: pointList(path),
      [SVG_ATTRIBUTE.markerEnd]: hasEndArrow ? marker : null,
      [SVG_ATTRIBUTE.markerStart]: hasStartArrow ? marker : null,
    },
  });
  if (label === '') return [line];

  const middle = path[Math.floor((path.length - 1) / 2)] ?? { x: 0, y: 0 };
  const after = path[Math.floor((path.length - 1) / 2) + 1] ?? middle;
  const center = { x: (middle.x + after.x) / 2, y: (middle.y + after.y) / 2 - SCENE_LAYOUT.labelGapY };
  const { fontSize, stroke } = SCENE_DEFAULT;
  return [line, labelText(doc, { lines: label.split('\n'), center, fontSize, color: stroke })];
}

/** Text without a size of its own can be wider than its place, so the frame has to fit it. */
function withTextSizes(scene: Scene): Scene {
  return {
    ...scene,
    shapes: scene.shapes.map((shape) => {
      if (shape.kind !== 'text') return shape;

      const size = textSize(shape.label, shape.fontSize);
      return { ...shape, width: Math.max(shape.width, size.width), height: Math.max(shape.height, size.height) };
    }),
  };
}

function drawing(doc: Document, original: Scene): HTMLElement {
  const scene = withTextSizes(original);
  const { left, top, width, height } = boundsOf(scene);
  const { diagram, markerId } = createDiagramFrame(doc, { name: SCENE_TEXT.name, width, height });
  setAttributes(diagram, { [SVG_ATTRIBUTE.className]: SCENE_CLASS.drawing });
  const place = { shapes: shapesById(scene), markerId };
  const children = [
    ...scene.shapes.flatMap((shape) => shapeNodes(doc, shape)),
    ...scene.connectors.flatMap((connector) => connectorNodes(doc, connector, place)),
  ];
  diagram.append(
    createSvgElement(doc, 'g', { attributes: { [SVG_ATTRIBUTE.transform]: `translate(${-left} ${-top})` }, children }),
  );
  return createElement(doc, 'div', { className: SCENE_CLASS.paper, children: [diagram] });
}

function copyButton(doc: Document, options: { label: string; title: string; write: () => string }): HTMLElement {
  const { label, title, write } = options;

  const copy = async (): Promise<void> => {
    const isCopied = await copyText(doc, write());
    flashButtonLabel(button, {
      label: isCopied ? SCENE_TEXT.copied : SCENE_TEXT.copyFailed,
      restoreLabel: label,
      durationMs: COPIED_MS,
    });
  };

  const button = createButton(doc, { className: SCENE_CLASS.action, label, title, onClick: () => void copy() });
  return button;
}

const SCENE_READERS: Readonly<Record<string, (source: string) => Scene | null>> = {
  excalidraw: readExcalidraw,
  drawio: readDrawio,
};

export function isSceneLanguage(language: string): boolean {
  return Object.hasOwn(SCENE_READERS, language);
}

/** Draws the scene, with buttons that take it to the real apps. Null when the source is no such drawing. */
export function renderScene(doc: Document, language: string, source: string): HTMLElement | null {
  const scene = source.length > SCENE_LIMIT.chars ? null : (SCENE_READERS[language]?.(source) ?? null);
  if (!scene) return null;

  return createElement(doc, 'figure', {
    className: SCENE_CLASS.figure,
    children: [
      drawing(doc, scene),
      createElement(doc, 'div', {
        className: SCENE_CLASS.actions,
        children: [
          copyButton(doc, {
            label: SCENE_TEXT.copyExcalidraw,
            title: SCENE_TEXT.copyExcalidrawTitle,
            write: () => writeExcalidraw(scene),
          }),
          copyButton(doc, {
            label: SCENE_TEXT.copyDrawio,
            title: SCENE_TEXT.copyDrawioTitle,
            write: () => writeDrawio(scene),
          }),
        ],
      }),
    ],
  });
}
