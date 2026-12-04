export interface MenuPoint {
  left: number;
  top: number;
}

/** Fit a menu to the viewport once. Later hovers must keep this point. */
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
  const overflowRight = left + width - (viewportWidth - margin);
  if (overflowRight > 0) {
    left = Math.max(margin, left - overflowRight);
  }
  if (left < margin) {
    left = margin;
  }
  if (top + height > viewportHeight - margin) {
    top = clientY - height;
  }
  if (top < margin) {
    top = margin;
  }
  if (top + height > viewportHeight - margin) {
    top = viewportHeight - margin - height;
  }
  return { left, top };
}

/** The first measurement wins. A hover or a submenu must not slide the menu. */
export function keepMenuPoint(placed: MenuPoint | null, next: MenuPoint): MenuPoint {
  return placed ?? next;
}
