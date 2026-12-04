const MENU_GAP_PX = 4;

/** Paint a menu over the page so a clipped toolbar row cannot hide it. */
export function placeMenuInFront(menu: HTMLElement, anchor: HTMLElement): void {
  const doc = anchor.ownerDocument;
  if (menu.parentElement !== doc.body) {
    doc.body.append(menu);
  }
  menu.hidden = false;
  const rect = anchor.getBoundingClientRect();
  const viewport = doc.documentElement?.clientWidth ?? 0;
  const width = menu.offsetWidth || menu.getBoundingClientRect().width || 184;
  const maxLeft = viewport > width + 16 ? viewport - width - 8 : 8;
  const left = Math.max(8, Math.min(rect.left, maxLeft));
  menu.style.position = 'fixed';
  menu.style.top = `${Math.round(rect.bottom + MENU_GAP_PX)}px`;
  menu.style.left = `${Math.round(left)}px`;
  menu.style.right = 'auto';
  menu.style.zIndex = '80';
}

export function restoreParkedMenu(menu: HTMLElement, host: HTMLElement): void {
  menu.hidden = true;
  menu.style.removeProperty('position');
  menu.style.removeProperty('top');
  menu.style.removeProperty('left');
  menu.style.removeProperty('right');
  menu.style.removeProperty('z-index');
  if (menu.parentElement !== host) {
    host.append(menu);
  }
}
