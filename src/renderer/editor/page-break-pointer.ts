import type { EditorView } from 'prosemirror-view';
import { blockContentElement } from './block-handle-plugin.js';
import { clientBand, type ClientBand } from './client-band.js';

function pagesViewActive(view: EditorView): boolean {
  return view.dom.closest('.page-canvas')?.getAttribute('data-page-view') === 'pages';
}

function pageZoomFactor(element: HTMLElement): number {
  const view = element.ownerDocument.defaultView;
  if (view === null || typeof view.getComputedStyle !== 'function') {
    return 1;
  }
  try {
    const raw = view.getComputedStyle(element).getPropertyValue('--page-zoom');
    const value = Number.parseFloat(raw);
    if (!Number.isFinite(value) || value <= 0) {
      return 1;
    }
    return value;
  } catch {
    return 1;
  }
}

/** Pointer hit band for a top-level block, including the page-break gap in Pages view. */
export function blockPointerBandRect(view: EditorView, blockIndex: number): ClientBand | null {
  const blockEl = blockContentElement(view, blockIndex);
  if (blockEl === null) {
    return null;
  }
  const node = view.state.doc.child(blockIndex);
  const rect = blockEl.getBoundingClientRect();
  let top = rect.top;
  let bottom = rect.bottom;
  if (blockEl.classList.contains('table-block')) {
    const table = blockEl.querySelector('.obelisk-table');
    if (table instanceof HTMLElement) {
      bottom = Math.max(bottom, table.getBoundingClientRect().bottom);
    }
  }
  if (node.type.name === 'page_break' && pagesViewActive(view)) {
    const zoom = pageZoomFactor(blockEl);
    bottom = Math.max(bottom, top + 20 * zoom);
    let sibling = blockEl.nextElementSibling;
    if (sibling instanceof HTMLElement && sibling.classList.contains('page-flow-spacer')) {
      bottom = Math.max(bottom, sibling.getBoundingClientRect().bottom);
      sibling = sibling.nextElementSibling;
    }
    if (sibling instanceof HTMLElement && !sibling.classList.contains('page-flow-spacer')) {
      bottom = Math.min(bottom, sibling.getBoundingClientRect().top - 2);
    }
  }
  return clientBand(rect.left, top, rect.width, bottom - top);
}

export function pointerOverBlockPointerBand(
  view: EditorView,
  blockIndex: number,
  clientX: number,
  clientY: number,
): boolean {
  const band = blockPointerBandRect(view, blockIndex);
  if (band === null || band.height <= 0 && view.state.doc.child(blockIndex).type.name !== 'page_break') {
    return false;
  }
  return clientX >= band.left
    && clientX <= band.right
    && clientY >= band.top
    && clientY <= band.bottom;
}