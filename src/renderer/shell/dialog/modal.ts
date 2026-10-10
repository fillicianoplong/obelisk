import { resetPageFocusToPointer } from '../page-focus.js';

const FOCUSABLE =
  'a[href], button:not([disabled]), input:not([disabled]):not([type="hidden"]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

export function htmlElement(node: Element, doc: Document): node is HTMLElement {
  const view = doc.defaultView;
  if (view !== null && typeof view.HTMLElement === 'function') {
    return node instanceof view.HTMLElement;
  }
  return node.nodeType === 1;
}

export function focusableElementsIn(root: Element): HTMLElement[] {
  const doc = root.ownerDocument;
  const seen = new Set<HTMLElement>();
  const items: HTMLElement[] = [];
  for (const node of root.querySelectorAll(FOCUSABLE)) {
    if (!htmlElement(node, doc)) {
      continue;
    }
    if (node.tabIndex < 0 && !node.matches('a[href], button, input, select, textarea')) {
      continue;
    }
    if (node.offsetParent === null && !node.getClientRects().length && node !== doc.activeElement) {
      const style = doc.defaultView?.getComputedStyle(node);
      if (style?.visibility === 'hidden' || style?.display === 'none') {
        continue;
      }
    }
    if (seen.has(node)) {
      continue;
    }
    seen.add(node);
    items.push(node);
  }
  return items;
}

export function handleDialogTabKey(event: KeyboardEvent, root: Element): void {
  if (event.key !== 'Tab') {
    return;
  }
  const items = focusableElementsIn(root);
  if (items.length === 0) {
    event.preventDefault();
    return;
  }
  const first = items[0];
  const last = items[items.length - 1];
  const doc = root.ownerDocument;
  const active = doc.activeElement;
  const inside = active !== null && htmlElement(active, doc) && root.contains(active);
  if (event.shiftKey) {
    if (!inside || active === first) {
      event.preventDefault();
      last.focus();
    }
    return;
  }
  if (!inside || active === last) {
    event.preventDefault();
    first.focus();
  }
}

export function setShellInertExcept(backdrop: HTMLElement): () => void {
  const doc = backdrop.ownerDocument;
  const shell = backdrop.closest('.shell');
  if (shell === null || !htmlElement(shell, doc)) {
    return () => {};
  }
  const touched: HTMLElement[] = [];
  for (const child of shell.children) {
    if (!htmlElement(child, doc) || child === backdrop || child.contains(backdrop)) {
      continue;
    }
    child.inert = true;
    touched.push(child);
  }
  return () => {
    for (const el of touched) {
      el.inert = false;
    }
  };
}

export function dialogPanelFromBackdrop(backdrop: Element): HTMLElement | null {
  const panel = backdrop.querySelector('.dir-dialog');
  if (panel === null) {
    return null;
  }
  return htmlElement(panel, backdrop.ownerDocument) ? panel : null;
}

export function topmostDirModalBackdrop(doc: Document = document): HTMLElement | null {
  const modals = doc.querySelectorAll('[data-dir-modal]');
  for (let index = modals.length - 1; index >= 0; index -= 1) {
    const candidate = modals[index];
    if (htmlElement(candidate, doc) && candidate.isConnected) {
      return candidate;
    }
  }
  return null;
}

export function retainDialogFocus(backdrop: Element, options?: { takeFromBody?: boolean }): void {
  const panel = dialogPanelFromBackdrop(backdrop);
  if (panel === null) {
    return;
  }
  const doc = backdrop.ownerDocument;
  const active = doc.activeElement;
  if (!options?.takeFromBody && (active === doc.body || active === doc.documentElement)) {
    return;
  }
  if (active !== null && htmlElement(active, doc) && panel.contains(active)) {
    return;
  }
  const items = focusableElementsIn(panel);
  if (items.length > 0) {
    items[0].focus({ preventScroll: true });
    return;
  }
  if (!panel.hasAttribute('tabindex')) {
    panel.tabIndex = -1;
  }
  panel.focus({ preventScroll: true });
}

export function rememberActiveElement(doc: Document = document): Element | null {
  return doc.activeElement;
}

export function restoreDialogFocus(prior: Element | null, doc: Document = document): void {
  const page = doc.querySelector('[data-region="page-editor"]');
  if (prior !== null && htmlElement(prior, doc) && prior.isConnected) {
    prior.focus({ preventScroll: true });
    if (prior.matches('[data-region="page-editor"]')) {
      resetPageFocusToPointer(prior);
    }
    return;
  }
  if (page !== null && htmlElement(page, doc)) {
    page.focus({ preventScroll: true });
    resetPageFocusToPointer(page);
  }
}