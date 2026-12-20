import { parseJson } from '../../shared/json-utils.ts';
import { fitPanel, isBounds, MIN_PANEL_HEIGHT_PX, MIN_PANEL_WIDTH_PX } from '../../panel/floating-panel/geometry.ts';
import type { Bounds } from '../../panel/floating-panel/geometry.ts';
import { POPOUT_FEATURE, POPOUT_FEATURE_ENABLED } from './popout-mount-constants.ts';

/** `availLeft` and `availTop` are Chromium's, not in the DOM typings. */
export type ScreenArea = { availLeft?: number; availTop?: number; availWidth: number; availHeight: number };

export type WindowPosition = Pick<Window, 'screenX' | 'screenY' | 'outerWidth' | 'outerHeight'>;

/** The part of Logseq's screen a window may use, without the menu bar and the Dock. */
export function screenWorkArea(screen: ScreenArea): Bounds {
  return {
    x: screen.availLeft ?? 0,
    y: screen.availTop ?? 0,
    width: screen.availWidth,
    height: screen.availHeight,
  };
}

/** Where the window opens: the saved place, kept on Logseq's screen, else at its right edge. */
export function fitPopoutBounds(area: Bounds, saved?: Bounds): Bounds {
  return fitPanel(area, saved);
}

export function parsePopoutBounds(saved: string | undefined): Bounds | undefined {
  const value = parseJson(saved ?? '');
  return isBounds(value) ? value : undefined;
}

export function formatPopoutBounds(bounds: Bounds): string {
  return JSON.stringify(bounds);
}

/** The window's outer place and size, in screen pixels: what `popoutFeatures` takes back. */
export function windowBounds(view: WindowPosition): Bounds {
  return { x: view.screenX, y: view.screenY, width: view.outerWidth, height: view.outerHeight };
}

/** The `window.open` features: place, size, the smallest size, and above other apps. */
export function popoutFeatures(bounds: Bounds): string {
  const features: Record<string, string | number> = {
    [POPOUT_FEATURE.left]: Math.round(bounds.x),
    [POPOUT_FEATURE.top]: Math.round(bounds.y),
    [POPOUT_FEATURE.width]: Math.round(bounds.width),
    [POPOUT_FEATURE.height]: Math.round(bounds.height),
    [POPOUT_FEATURE.minWidth]: MIN_PANEL_WIDTH_PX,
    [POPOUT_FEATURE.minHeight]: MIN_PANEL_HEIGHT_PX,
    [POPOUT_FEATURE.alwaysOnTop]: POPOUT_FEATURE_ENABLED,
  };
  return Object.entries(features)
    .map(([name, value]) => `${name}=${value}`)
    .join(',');
}
