import type { Point } from './mermaid-svg.ts';

/**
 * A drawing that a model wrote as Excalidraw JSON or as diagrams.net XML, reduced to what both can express. The panel
 * draws a scene itself, so nothing is loaded from either website, and exports it to both formats.
 */

export type ShapeKind = 'rectangle' | 'ellipse' | 'diamond' | 'text';

export type SceneStyle = { stroke: string; fill: string | null; isDashed: boolean };
export type SceneShape = SceneStyle & {
  id: string;
  kind: ShapeKind;
  x: number;
  y: number;
  width: number;
  height: number;
  label: string;
  fontSize: number;
  isRounded: boolean;
};
export type SceneConnector = SceneStyle & {
  id: string;
  /** Ids of the shapes it joins. An end without a shape is where `points` says. */
  from: string | null;
  to: string | null;
  points: readonly Point[];
  label: string;
  hasStartArrow: boolean;
  hasEndArrow: boolean;
};
export type Scene = { shapes: readonly SceneShape[]; connectors: readonly SceneConnector[] };

export const SCENE_LIMIT = { chars: 200_000, elements: 400, labelChars: 600, coordinate: 100_000 } as const;
export const SCENE_DEFAULT = { stroke: '#1e1e1e', width: 160, height: 70, fontSize: 16, lineHeight: 1.25 } as const;

const HEX_COLOR = /^#[0-9a-f]{3,8}$/iu;
const NAMED_COLOR = /^[a-z]{3,20}$/iu;
const NO_COLOR = new Set(['none', 'transparent', 'default']);
/** Good enough to size text that nothing has measured. */
const CHAR_WIDTH_RATIO = 0.56;

/** Colours are copied into attributes, so anything else, such as `url(…)`, is dropped. */
export function sceneColor(value: unknown): string | null {
  if (typeof value !== 'string' || NO_COLOR.has(value.toLowerCase())) return null;

  return HEX_COLOR.test(value) || NAMED_COLOR.test(value) ? value : null;
}

export function sceneNumber(value: unknown, fallback: number): number {
  const number = typeof value === 'string' && value.trim() !== '' ? Number(value) : value;
  if (typeof number !== 'number' || !Number.isFinite(number)) return fallback;

  return Math.min(SCENE_LIMIT.coordinate, Math.max(-SCENE_LIMIT.coordinate, number));
}

export function textSize(text: string, fontSize: number): { width: number; height: number } {
  const lines = text.split('\n');
  return {
    width: Math.max(...lines.map((line) => line.length), 1) * fontSize * CHAR_WIDTH_RATIO,
    height: lines.length * fontSize * SCENE_DEFAULT.lineHeight,
  };
}

export function centerOf({ x, y, width, height }: SceneShape): Point {
  return { x: x + width / 2, y: y + height / 2 };
}

/** How far to go from the centre towards a point to reach the outline: 1 is the point itself. */
function outlineShare({ kind, width, height }: SceneShape, dx: number, dy: number): number {
  const across = Math.abs(dx) / (width / 2);
  const down = Math.abs(dy) / (height / 2);
  if (kind === 'ellipse') return 1 / Math.max(Math.hypot(across, down), 1);
  if (kind === 'diamond') return 1 / Math.max(across + down, 1);

  return 1 / Math.max(across, down, 1);
}

function outlinePoint(shape: SceneShape, toward: Point): Point {
  const center = centerOf(shape);
  const dx = toward.x - center.x;
  const dy = toward.y - center.y;
  const share = outlineShare(shape, dx, dy);
  return { x: center.x + dx * share, y: center.y + dy * share };
}

/** Where a joined end touches its shape, seen from the next point of the line or else from the other shape. */
function joinedEnd(shape: SceneShape, neighbour: Point | undefined, other: SceneShape | undefined): Point[] {
  const toward = neighbour ?? (other && centerOf(other));
  return toward ? [outlinePoint(shape, toward)] : [];
}

/** The line of a connector. A joined end sits on the outline of its shape, whatever the points said. */
export function connectorPath({ from, to, points }: SceneConnector, shapes: ReadonlyMap<string, SceneShape>): Point[] {
  const fromShape = shapes.get(from ?? '');
  const toShape = shapes.get(to ?? '');
  const between = points.slice(fromShape ? 1 : 0, toShape ? -1 : undefined);
  return [
    ...(fromShape ? joinedEnd(fromShape, between[0], toShape) : []),
    ...between,
    ...(toShape ? joinedEnd(toShape, between.at(-1), fromShape) : []),
  ];
}

export function shapesById({ shapes }: Scene): ReadonlyMap<string, SceneShape> {
  return new Map(shapes.map((shape) => [shape.id, shape]));
}

/** Null for a drawing with nothing to see. */
export function sceneOf(shapes: readonly SceneShape[], connectors: readonly SceneConnector[]): Scene | null {
  const byId = new Map(shapes.map((shape) => [shape.id, shape]));
  const visible = connectors.filter((connector) => connectorPath(connector, byId).length > 1);
  const count = shapes.length + visible.length;
  return count === 0 || count > SCENE_LIMIT.elements ? null : { shapes, connectors: visible };
}
