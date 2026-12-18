export interface MenuPoint {
  left: number;
  top: number;
}

/** The visible window, excluding a scrollbar when the layout viewport is smaller. */
export function readMenuViewport(win: Window): { width: number; height: number } {
  const root = win.document.documentElement;
  const visual = win.visualViewport;
  const widths = [win.innerWidth, root.clientWidth];
  const heights = [win.innerHeight, root.clientHeight];
  if (visual !== null && visual !== undefined) {
    if (typeof visual.width === 'number' && visual.width > 0) {
      widths.push(visual.width);
    }
    if (typeof visual.height === 'number' && visual.height > 0) {
      heights.push(visual.height);
    }
  }
  const width = Math.min(...widths.filter((value) => value > 0));
  const height = Math.min(...heights.filter((value) => value > 0));
  return {
    width: Number.isFinite(width) ? width : win.innerWidth,
    height: Number.isFinite(height) ? height : win.innerHeight,
  };
}

/** Fit a menu to the viewport. Overflow flips it left of or above the pointer, then clamps. */
export function clampedMenuPoint(
  clientX: number,
  clientY: number,
  width: number,
  height: number,
  viewportWidth: number,
  viewportHeight: number,
  margin = 8,
): MenuPoint {
  let left = clientX;
  let top = clientY;
  if (left + width > viewportWidth - margin) {
    left = clientX - width;
  }
  if (left < margin) {
    left = margin;
  }
  if (left + width > viewportWidth - margin) {
    left = Math.max(margin, viewportWidth - margin - width);
  }
  if (top + height > viewportHeight - margin) {
    top = clientY - height;
  }
  if (top < margin) {
    top = margin;
  }
  if (top + height > viewportHeight - margin) {
    top = Math.max(margin, viewportHeight - margin - height);
  }
  return { left, top };
}

/** The first measurement wins. A hover or a submenu must not slide the menu. */
export function keepMenuPoint(placed: MenuPoint | null, next: MenuPoint): MenuPoint {
  return placed ?? next;
}

/**
 * Keep a menu that still fits. If the locked point would run off the window
 * (the menu grew, or the pointer is near the bottom), use the flipped point.
 */
export function menuPointOrReflip(
  placed: MenuPoint | null,
  next: MenuPoint,
  height: number,
  viewportHeight: number,
  margin = 8,
  width = 0,
  viewportWidth = Number.POSITIVE_INFINITY,
): MenuPoint {
  if (placed === null) {
    return next;
  }
  const clipsBottom = placed.top + height > viewportHeight - margin;
  const clipsTop = placed.top < margin;
  const clipsRight = width > 0 && placed.left + width > viewportWidth - margin;
  const clipsLeft = placed.left < margin;
  if (clipsBottom || clipsTop || clipsRight || clipsLeft) {
    return next;
  }
  return placed;
}
