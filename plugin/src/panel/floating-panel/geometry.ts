export type Bounds = { x: number; y: number; width: number; height: number };
export const EDGES = ['n', 'e', 's', 'w', 'nw', 'ne', 'se', 'sw'] as const;
export type Gesture = (typeof EDGES)[number] | 'move';

/** The smallest chat, floating in Logseq or in its own window. */
export const MIN_PANEL_WIDTH_PX = 320;
export const MIN_PANEL_HEIGHT_PX = 320;
const GAP = 10;
const DEFAULT_SIZE = { width: 440, height: 640, right: 14 };
const MAC_TOP = 38;

const BOUNDS_KEYS = ['x', 'y', 'width', 'height'] as const;

/** Saved bounds are settings text: every edge must be a finite number. */
export function isBounds(value: unknown): value is Bounds {
  if (value === null || typeof value !== 'object') return false;

  const record = value as Record<string, unknown>;
  return BOUNDS_KEYS.every((key) => Number.isFinite(record[key]));
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

/** Leave room to grab the outside half of each handle, including at the screen edges. */
export function workArea(view: Window, mac: boolean): Bounds {
  const top = mac ? MAC_TOP : GAP;
  return {
    x: GAP,
    y: top,
    width: Math.max(1, view.innerWidth - 2 * GAP),
    height: Math.max(1, view.innerHeight - top - GAP),
  };
}

export function fitPanel(area: Bounds, saved?: Bounds): Bounds {
  const width = clamp(saved?.width ?? DEFAULT_SIZE.width, MIN_PANEL_WIDTH_PX, area.width);
  const height = clamp(saved?.height ?? DEFAULT_SIZE.height, MIN_PANEL_HEIGHT_PX, area.height);
  const right = area.x + area.width - width;
  const bottom = area.y + area.height - height;
  return {
    x: clamp(saved?.x ?? right - DEFAULT_SIZE.right, area.x, right),
    y: clamp(saved?.y ?? Math.round((area.y + bottom) / 2), area.y, bottom),
    width,
    height,
  };
}

/** Clamp only the moving edges so the opposite corner never drifts at the size limits. */
export function dragPanel(area: Bounds, start: Bounds, drag: { gesture: Gesture; dx: number; dy: number }): Bounds {
  const { gesture, dx, dy } = drag;
  if (gesture === 'move') return fitPanel(area, { ...start, x: start.x + dx, y: start.y + dy });

  const right = start.x + start.width;
  const bottom = start.y + start.height;
  const minWidth = Math.min(MIN_PANEL_WIDTH_PX, area.width);
  const minHeight = Math.min(MIN_PANEL_HEIGHT_PX, area.height);
  const x = gesture.includes('w') ? clamp(start.x + dx, area.x, right - minWidth) : start.x;
  const y = gesture.includes('n') ? clamp(start.y + dy, area.y, bottom - minHeight) : start.y;
  const endX = gesture.includes('e') ? clamp(right + dx, x + minWidth, area.x + area.width) : right;
  const endY = gesture.includes('s') ? clamp(bottom + dy, y + minHeight, area.y + area.height) : bottom;
  return { x, y, width: endX - x, height: endY - y };
}
