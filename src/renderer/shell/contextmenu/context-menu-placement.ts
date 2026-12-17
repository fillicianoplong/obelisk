import {
  clampedMenuPoint,
  menuPointOrReflip,
  readMenuViewport,
  type MenuPoint,
} from '../menus/place-menu.js';

export function applyContextMenuHostPoint(
  host: HTMLElement,
  point: MenuPoint,
  win: Window,
  margin = 8,
): void {
  const viewport = readMenuViewport(win);
  host.style.setProperty('--context-menu-left', `${point.left}px`);
  host.style.setProperty('--context-menu-top', `${point.top}px`);
  host.style.setProperty('--menu-max-width', `${Math.max(0, viewport.width - margin * 2)}px`);
  host.style.setProperty('--menu-max-height', `${Math.max(0, viewport.height - margin * 2)}px`);
}

/** Seed the host at the pointer before the panel is measured. */
export function provisionalContextMenuPoint(
  clientX: number,
  clientY: number,
  win: Window,
  margin = 8,
): MenuPoint {
  const viewport = readMenuViewport(win);
  return clampedMenuPoint(clientX, clientY, 1, 1, viewport.width, viewport.height, margin);
}

export function measureContextMenuRootPanel(host: HTMLElement): { width: number; height: number } | null {
  const panel = host.querySelector('.menu-panel--root');
  if (!(panel instanceof HTMLElement)) {
    return null;
  }
  const box = panel.getBoundingClientRect();
  if (box.width < 8 || box.height < 8) {
    return null;
  }
  return { width: box.width, height: box.height };
}

/**
 * Position the context menu from the pointer and the measured root panel.
 * Returns the locked point, or null when the panel is not ready yet.
 */
export function placeContextMenuAtPointer(
  host: HTMLElement,
  clientX: number,
  clientY: number,
  placed: MenuPoint | null,
  win: Window,
  margin = 8,
): MenuPoint | null {
  const size = measureContextMenuRootPanel(host);
  if (size === null) {
    return placed;
  }
  const viewport = readMenuViewport(win);
  const next = clampedMenuPoint(
    clientX,
    clientY,
    size.width,
    size.height,
    viewport.width,
    viewport.height,
    margin,
  );
  const point = menuPointOrReflip(
    placed,
    next,
    size.height,
    viewport.height,
    margin,
    size.width,
    viewport.width,
  );
  applyContextMenuHostPoint(host, point, win, margin);
  return point;
}