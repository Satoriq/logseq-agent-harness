import { isRecord } from '../../../../core/src/shared/guards.ts';
import type { Point } from './mermaid-svg.ts';
import {
  centerOf,
  connectorPath,
  SCENE_DEFAULT,
  SCENE_LIMIT,
  sceneColor,
  sceneNumber,
  sceneOf,
  shapesById,
  textSize,
} from './scene.ts';
import type { Scene, SceneConnector, SceneShape, SceneStyle, ShapeKind } from './scene.ts';

/** Reads Excalidraw files, its clipboard, and the short form that models write (`label`, `start`, `end`). */

const SOLID = 'solid';
const TEXT_TYPE = 'text';
const ARROW_TYPE = 'arrow';

type RawElement = Readonly<Record<string, unknown>>;

const SHAPE_KINDS: Readonly<Record<string, ShapeKind>> = {
  rectangle: 'rectangle',
  ellipse: 'ellipse',
  diamond: 'diamond',
  text: TEXT_TYPE,
};
const CONNECTOR_KINDS = new Set(['arrow', 'line', 'draw', 'freedraw']);

function parseJson(source: string): unknown {
  try {
    return JSON.parse(source) as unknown;
  } catch {
    return null;
  }
}

function elementsIn(source: string): RawElement[] {
  const value = parseJson(source);
  const elements = isRecord(value) ? value['elements'] : value;
  return Array.isArray(elements) ? elements.filter(isRecord).filter((element) => element['isDeleted'] !== true) : [];
}

function textOf(value: unknown): string {
  const text = isRecord(value) ? value['text'] : value;
  return typeof text === 'string' ? text.slice(0, SCENE_LIMIT.labelChars) : '';
}

function idOf(value: unknown): string | null {
  return typeof value === 'string' && value !== '' ? value : null;
}

function styleOf(raw: RawElement): SceneStyle {
  return {
    stroke: sceneColor(raw['strokeColor']) ?? SCENE_DEFAULT.stroke,
    fill: sceneColor(raw['backgroundColor']),
    isDashed: raw['strokeStyle'] !== undefined && raw['strokeStyle'] !== SOLID,
  };
}

/** In a file, the words in a shape are an element of their own that names the shape. */
function boundTexts(elements: readonly RawElement[]): ReadonlyMap<string, string> {
  return new Map(
    elements.flatMap((raw) => {
      const container = idOf(raw['containerId']);
      return container === null ? [] : [[container, textOf(raw)] as const];
    }),
  );
}

type Reading = { texts: ReadonlyMap<string, string> };

function shapeFrom(raw: RawElement, index: number, { texts }: Reading): SceneShape | null {
  const kind = SHAPE_KINDS[String(raw['type'])];
  if (!kind || idOf(raw['containerId']) !== null) return null;

  const id = idOf(raw['id']) ?? `shape-${index}`;
  const label = textOf(raw['label'] ?? raw['text']) || (texts.get(id) ?? '');
  const fontSize = sceneNumber(raw['fontSize'], SCENE_DEFAULT.fontSize);
  const size = kind === 'text' ? textSize(label, fontSize) : SCENE_DEFAULT;
  return {
    ...{ id, kind, label, fontSize, ...styleOf(raw) },
    x: sceneNumber(raw['x'], 0),
    y: sceneNumber(raw['y'], 0),
    width: Math.max(1, sceneNumber(raw['width'], size.width)),
    height: Math.max(1, sceneNumber(raw['height'], size.height)),
    isRounded: raw['roundness'] !== undefined && raw['roundness'] !== null,
  };
}

function pointsOf(raw: RawElement): Point[] {
  const x = sceneNumber(raw['x'], 0);
  const y = sceneNumber(raw['y'], 0);
  const { points } = raw;

  if (!Array.isArray(points)) {
    return [
      { x, y },
      { x: x + sceneNumber(raw['width'], 0), y: y + sceneNumber(raw['height'], 0) },
    ];
  }

  return points
    .slice(0, SCENE_LIMIT.elements)
    .filter((point): point is unknown[] => Array.isArray(point))
    .map(([dx, dy]) => ({ x: x + sceneNumber(dx, 0), y: y + sceneNumber(dy, 0) }));
}

function joinedId(short: unknown, binding: unknown): string | null {
  if (isRecord(short)) return idOf(short['id']);

  return isRecord(binding) ? idOf(binding['elementId']) : null;
}

function connectorFrom(raw: RawElement, index: number, { texts }: Reading): SceneConnector | null {
  if (!CONNECTOR_KINDS.has(String(raw['type']))) return null;

  const id = idOf(raw['id']) ?? `line-${index}`;
  const isArrow = raw['type'] === ARROW_TYPE;
  const { startArrowhead = null, endArrowhead = isArrow ? ARROW_TYPE : null } = raw;
  return {
    ...{ id, ...styleOf(raw), fill: null },
    from: joinedId(raw['start'], raw['startBinding']),
    to: joinedId(raw['end'], raw['endBinding']),
    points: pointsOf(raw),
    label: textOf(raw['label']) || (texts.get(id) ?? ''),
    hasStartArrow: startArrowhead !== null,
    hasEndArrow: endArrowhead !== null,
  };
}

export function readExcalidraw(source: string): Scene | null {
  const elements = elementsIn(source);
  const reading = { texts: boundTexts(elements) };
  const present = <Item>(item: Item | null): item is Item => item !== null;
  return sceneOf(
    elements.map((raw, index) => shapeFrom(raw, index, reading)).filter(present),
    elements.map((raw, index) => connectorFrom(raw, index, reading)).filter(present),
  );
}

// ---------- writing ----------

const SEED = 1;
const FONT_FAMILY = 5;
const ROUNDNESS_TYPE = 3;
const BINDING_GAP = 4;
const LABEL_SUFFIX = '-label';
const ORIGIN: Point = { x: 0, y: 0 };

type Box = { id: string; x: number; y: number; width: number; height: number };

/** Every field a file has, because Excalidraw is strict about some of them. */
function baseElement(type: string, box: Box, { stroke, fill, isDashed }: SceneStyle) {
  return {
    ...{ type, ...box, angle: 0, strokeColor: stroke, backgroundColor: fill ?? 'transparent', fillStyle: SOLID },
    ...{ strokeWidth: 2, strokeStyle: isDashed ? 'dashed' : SOLID, roughness: 1, opacity: 100, groupIds: [] },
    ...{ frameId: null, roundness: null, seed: SEED, version: 1, versionNonce: SEED, isDeleted: false },
    ...{ boundElements: null, updated: 1, link: null, locked: false },
  };
}

type TextOptions = { id: string; text: string; fontSize: number; stroke: string; center: Point; container?: string };

function textElement({ id, text, fontSize, stroke, center, container }: TextOptions) {
  const { width, height } = textSize(text, fontSize);
  const box = { id, x: center.x - width / 2, y: center.y - height / 2, width, height };
  return {
    ...baseElement(TEXT_TYPE, box, { stroke, fill: null, isDashed: false }),
    ...{ text, originalText: text, fontSize, fontFamily: FONT_FAMILY, lineHeight: SCENE_DEFAULT.lineHeight },
    ...{ textAlign: container ? 'center' : 'left', verticalAlign: container ? 'middle' : 'top' },
    ...{ containerId: container ?? null, autoResize: true },
  };
}

function shapeElements(shape: SceneShape, connectors: readonly SceneConnector[]): RawElement[] {
  const { id, kind, label, fontSize, stroke } = shape;
  const center = centerOf(shape);
  if (kind === 'text') return [textElement({ id, text: label, fontSize, stroke, center })];

  const { x, y, width, height } = shape;
  const joined = connectors.filter(({ from, to }) => from === id || to === id);
  const labelId = `${id}${LABEL_SUFFIX}`;
  const bound = [
    ...joined.map((connector) => ({ id: connector.id, type: ARROW_TYPE })),
    ...(label === '' ? [] : [{ id: labelId, type: TEXT_TYPE }]),
  ];
  return [
    {
      ...baseElement(kind, { id, x, y, width, height }, shape),
      roundness: shape.isRounded ? { type: ROUNDNESS_TYPE } : null,
      boundElements: bound,
    },
    ...(label === ''
      ? []
      : [textElement({ id: labelId, text: label, fontSize, stroke: SCENE_DEFAULT.stroke, center, container: id })]),
  ];
}

function bindingOf(elementId: string | null, shapes: ReadonlyMap<string, SceneShape>) {
  return elementId !== null && shapes.has(elementId) ? { elementId, focus: 0, gap: BINDING_GAP } : null;
}

function arrowheadOf(isShown: boolean) {
  return isShown ? ARROW_TYPE : null;
}

function connectorLine(connector: SceneConnector, path: readonly Point[], shapes: ReadonlyMap<string, SceneShape>) {
  const { id, from, to, hasStartArrow, hasEndArrow } = connector;
  const [start = ORIGIN] = path;
  const end = path.at(-1) ?? start;
  const box = { id, ...start, width: Math.abs(end.x - start.x), height: Math.abs(end.y - start.y) };
  const [startBinding, endBinding] = [bindingOf(from, shapes), bindingOf(to, shapes)];
  // Only an arrow can be joined to shapes.
  const isArrow = [hasStartArrow, hasEndArrow, startBinding, endBinding].some(Boolean);
  return {
    ...baseElement(isArrow ? ARROW_TYPE : 'line', box, connector),
    ...{ points: path.map(({ x, y }) => [x - start.x, y - start.y]), lastCommittedPoint: null },
    ...{ startBinding, endBinding },
    ...{ startArrowhead: arrowheadOf(hasStartArrow), endArrowhead: arrowheadOf(hasEndArrow) },
  };
}

function connectorElements(connector: SceneConnector, shapes: ReadonlyMap<string, SceneShape>): RawElement[] {
  const { id, label: text, stroke } = connector;
  const path = connectorPath(connector, shapes);
  const line = connectorLine(connector, path, shapes);
  if (text === '') return [line];

  const [start = ORIGIN] = path;
  const end = path.at(-1) ?? start;
  const center = { x: (start.x + end.x) / 2, y: (start.y + end.y) / 2 };
  const labelId = `${id}${LABEL_SUFFIX}`;
  return [
    { ...line, boundElements: [{ id: labelId, type: TEXT_TYPE }] },
    textElement({ id: labelId, text, fontSize: SCENE_DEFAULT.fontSize, stroke, center, container: id }),
  ];
}

/** For the clipboard: pasting it on excalidraw.com, or in the app, gives shapes that can be edited. */
export function writeExcalidraw(scene: Scene): string {
  const shapes = shapesById(scene);
  const elements = [
    ...scene.shapes.flatMap((shape) => shapeElements(shape, scene.connectors)),
    ...scene.connectors.flatMap((connector) => connectorElements(connector, shapes)),
  ];
  return JSON.stringify({ type: 'excalidraw/clipboard', elements, files: {} });
}
