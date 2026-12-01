export type GlobalToolbarSide = 'left' | 'right';

export function globalToolbarEnabled(doc: Document): boolean {
  return doc.querySelector('.shell[data-global-toolbar="on"]') !== null;
}

function dockHost(doc: Document, side: GlobalToolbarSide): HTMLElement | null {
  const selector = side === 'left' ? '[data-global-toolbar-left]' : '[data-global-toolbar-right]';
  const host = doc.querySelector(selector);
  return host instanceof HTMLElement ? host : null;
}

export function dockBubbleRoot(root: HTMLElement, side: GlobalToolbarSide): boolean {
  const doc = root.ownerDocument;
  if (!globalToolbarEnabled(doc)) {
    return false;
  }
  const host = dockHost(doc, side);
  if (host === null) {
    return false;
  }
  root.classList.add('bubble--docked', `bubble--dock-${side}`);
  root.style.removeProperty('bottom');
  root.style.removeProperty('left');
  root.style.removeProperty('top');
  root.style.removeProperty('transform');
  root.style.removeProperty('position');
  root.style.removeProperty('max-width');
  root.style.removeProperty('width');
  if (root.parentElement !== host) {
    host.append(root);
  }
  return true;
}

export function clearDockSide(doc: Document, side: GlobalToolbarSide): void {
  const host = dockHost(doc, side);
  if (host === null) {
    return;
  }
  host.replaceChildren();
}