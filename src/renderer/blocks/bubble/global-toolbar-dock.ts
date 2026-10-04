const ROW_SELECTOR = '[data-global-toolbar-row]';

export function globalToolbarEnabled(doc: Document): boolean {
  return doc.querySelector('.shell[data-global-toolbar="on"]') !== null;
}

function toolbarRow(doc: Document): HTMLElement | null {
  const host = doc.querySelector(ROW_SELECTOR);
  return host instanceof HTMLElement ? host : null;
}

export function dockBubbleRoot(root: HTMLElement): boolean {
  const doc = root.ownerDocument;
  if (!globalToolbarEnabled(doc)) {
    return false;
  }
  const host = toolbarRow(doc);
  if (host === null) {
    return false;
  }
  root.classList.add('bubble--docked');
  root.classList.remove('bubble--dock-left', 'bubble--dock-right');
  root.style.removeProperty('bottom');
  root.style.removeProperty('left');
  root.style.removeProperty('top');
  root.style.removeProperty('transform');
  root.style.removeProperty('position');
  root.style.removeProperty('width');
  if (root.parentElement !== host) {
    host.append(root);
  }
  root.hidden = false;
  root.classList.add('bubble--shown');
  return true;
}

export function clearToolbarRow(doc: Document): void {
  const host = toolbarRow(doc);
  host?.replaceChildren();
}