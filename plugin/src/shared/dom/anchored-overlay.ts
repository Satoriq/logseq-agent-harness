export type AnchoredOverlayBounds = Pick<DOMRectReadOnly, 'top' | 'bottom' | 'left' | 'width'>;
export type AnchoredOverlaySize = { width: number; height: number };

export const DEFAULT_ANCHORED_OVERLAY_GAP_PX = 6;

export type AnchoredOverlayPositionOptions = {
  hostBounds: AnchoredOverlayBounds;
  anchorBounds: AnchoredOverlayBounds;
  overlaySize: AnchoredOverlaySize;
  gapPx?: number;
};

export type AnchoredOverlayHeightOptions = {
  hostBounds: AnchoredOverlayBounds;
  anchorBounds: AnchoredOverlayBounds;
  gapPx?: number;
};

/** Places an overlay above its anchor when it fits there, otherwise immediately below it. */
export function anchoredOverlayPosition(options: AnchoredOverlayPositionOptions): { top: number; left: number } {
  const { hostBounds, anchorBounds, overlaySize, gapPx = DEFAULT_ANCHORED_OVERLAY_GAP_PX } = options;
  const spaceAbove = anchorBounds.top - hostBounds.top - overlaySize.height - gapPx;
  const below = anchorBounds.bottom - hostBounds.top + gapPx;
  // A rounded offsetHeight can exceed the available space by a fraction of a pixel.
  const fitsBelow = below + overlaySize.height + gapPx <= hostBounds.bottom - hostBounds.top;
  return {
    top: spaceAbove >= gapPx || !fitsBelow ? Math.max(gapPx, spaceAbove) : below,
    left: Math.max(gapPx, Math.min(anchorBounds.left - hostBounds.left, hostBounds.width - overlaySize.width - gapPx)),
  };
}

/** The largest height that leaves the same top and bottom clearance around an anchored overlay. */
export function anchoredOverlayMaximumHeight(options: AnchoredOverlayHeightOptions): number {
  const { hostBounds, anchorBounds, gapPx = DEFAULT_ANCHORED_OVERLAY_GAP_PX } = options;
  return Math.max(anchorBounds.top - hostBounds.top, hostBounds.bottom - anchorBounds.bottom) - gapPx * 2;
}
