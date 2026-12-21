import { Menu, nativeImage, Tray } from 'electron';
import type { NativeImage } from 'electron';
import { HELPER_TEXT, TRAY_ICON, TRAY_SHAPE } from './helper-main-constants.ts';

/** The tray (menu bar) icon: a speech bubble with three dots, drawn here as pixels so the app ships no image. */

const { bubble: BUBBLE, tail: TAIL, dots: DOTS } = TRAY_SHAPE;
const BYTES_PER_PIXEL = 4;
const HALF = 0.5;

type Point = readonly [number, number];

/** Which side of the line from `from` to `to` the point lies on. */
function side(point: Point, from: Point, to: Point): number {
  return (point[0] - to[0]) * (from[1] - to[1]) - (from[0] - to[0]) * (point[1] - to[1]);
}

function inRoundedRect(u: number, v: number): boolean {
  if (u < BUBBLE.left || u > BUBBLE.right || v < BUBBLE.top || v > BUBBLE.bottom) return false;

  const cornerX = Math.min(Math.max(u, BUBBLE.left + BUBBLE.radius), BUBBLE.right - BUBBLE.radius);
  const cornerY = Math.min(Math.max(v, BUBBLE.top + BUBBLE.radius), BUBBLE.bottom - BUBBLE.radius);
  return Math.hypot(u - cornerX, v - cornerY) <= BUBBLE.radius;
}

function inTail(u: number, v: number): boolean {
  const [first, second, third] = TAIL;
  const point: Point = [u, v];
  const sides = [side(point, first, second), side(point, second, third), side(point, third, first)];
  return sides.every((value) => value >= 0) || sides.every((value) => value <= 0);
}

function inDot(u: number, v: number): boolean {
  return DOTS.xs.some((x) => Math.hypot(u - x, v - DOTS.y) <= DOTS.radius);
}

function bitmap(pixels: number, color: readonly number[]): Buffer {
  const buffer = Buffer.alloc(pixels * pixels * BYTES_PER_PIXEL);

  for (let row = 0; row < pixels; row += 1) {
    for (let column = 0; column < pixels; column += 1) {
      const u = (column + HALF) / pixels;
      const v = (row + HALF) / pixels;
      const isInk = (inRoundedRect(u, v) || inTail(u, v)) && !inDot(u, v);
      if (isInk) buffer.set(color, (row * pixels + column) * BYTES_PER_PIXEL);
    }
  }

  return buffer;
}

function trayImage(isMac: boolean): NativeImage {
  const color = isMac ? TRAY_ICON.template : TRAY_ICON.accent;
  const size = TRAY_ICON.size;
  const image = nativeImage.createFromBitmap(bitmap(size, color), { width: size, height: size, scaleFactor: 1 });

  for (const scale of TRAY_ICON.scales.slice(1)) {
    const pixels = size * scale;
    image.addRepresentation({ scaleFactor: scale, width: pixels, height: pixels, buffer: bitmap(pixels, color) });
  }

  // macOS tints a template image for light and dark menu bars.
  if (isMac) image.setTemplateImage(true);

  return image;
}

export type TrayActions = { toggle: () => void; openLogseq: () => void; selfCheck: () => void; quit: () => void };

export function createTray(isMac: boolean, actions: TrayActions): Tray {
  const tray = new Tray(trayImage(isMac));
  tray.setToolTip(HELPER_TEXT.tooltip);
  tray.setContextMenu(
    Menu.buildFromTemplate([
      { label: HELPER_TEXT.showHide, click: actions.toggle },
      { label: HELPER_TEXT.openLogseq, click: actions.openLogseq },
      { type: 'separator' },
      { label: HELPER_TEXT.selfCheck, click: actions.selfCheck },
      { type: 'separator' },
      { label: HELPER_TEXT.quit, click: actions.quit },
    ]),
  );
  // Windows and Linux: a click shows or hides the chat; the menu opens with a right click.
  if (!isMac) tray.on('click', actions.toggle);

  return tray;
}
