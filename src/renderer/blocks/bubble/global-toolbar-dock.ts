import { bubbleLayoutPaused } from './bubble-pointer-lock.js';

const ROW_SELECTOR = '[data-global-toolbar-row]';

export function globalToolbarEnabled(doc: Document): boolean {
  return doc.querySelector('.shell[data-global-toolbar="on"]') !== null;
}

function toolbarRow(doc: Document): HTMLElement | null {
  const host = doc.querySelector(ROW_SELECTOR);
  return host instanceof HTMLElement ? host : null;
}

/** Keep a bubble in the document when it leaves the row, so it can dock again. */
export function parkBubble(root: HTMLElement): void {
  if (bubbleLayoutPaused()) {
    return;
  }
  root.classList.remove('bubble--docked', 'bubble--shown');
  root.classList.add('bubble--parked');
  const doc = root.ownerDocument;
  if (root.parentElement !== doc.body) {
    doc.body.append(root);
  }
}

export function dockBubbleRoot(root: HTMLElement, keep: HTMLElement | null = null): boolean {
  if (bubbleLayoutPaused()) {
    return false;
  }
  const doc = root.ownerDocument;
  if (!globalToolbarEnabled(doc)) {
    return false;
  }
  const host = toolbarRow(doc);
  if (host === null) {
    return false;
  }
  if (!root.isConnected) {
    doc.body.append(root);
  }
  for (const child of [...host.children]) {
    if (child !== root && child !== keep && child instanceof HTMLElement) {
      parkBubble(child);
    }
  }
  root.classList.add('bubble--docked');
  root.classList.remove('bubble--dock-left', 'bubble--dock-right', 'bubble--parked');
  for (const name of ['bottom', 'left', 'top', 'transform', 'position']) {
    if (root.style.getPropertyValue(name) !== '') {
      root.style.removeProperty(name);
    }
  }
  if (root.style.width !== '' && root.style.width !== 'max-content') {
    root.style.removeProperty('width');
  }
  if (root.style.minWidth !== '0px' && root.style.minWidth !== '0') {
    root.style.minWidth = '0';
  }
  if (root.parentElement !== host) {
    host.append(root);
  }
  if (root.hidden) {
    root.hidden = false;
  }
  root.classList.add('bubble--shown');
  return true;
}

export function clearToolbarRow(doc: Document): void {
  const host = toolbarRow(doc);
  host?.replaceChildren();
}