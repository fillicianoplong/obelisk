import type { EditorView } from 'prosemirror-view';
import { blockContentElement } from './block-handle-plugin.js';
import { clientBand, type ClientBand } from './client-band.js';

const PAGE_BREAK_CHROME_REM = 1.25;

function pagesViewActive(view: EditorView): boolean {
  return view.dom.closest('.page-canvas')?.getAttribute('data-page-view') === 'pages';
}

export function pageZoomFactor(element: HTMLElement): number {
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

/** Fixed Pages-view hit chrome; must not track layout spacers or the break node's own box. */
export function pageBreakChromeHeightPx(element: HTMLElement): number {
  const win = element.ownerDocument.defaultView;
  const zoom = pageZoomFactor(element);
  if (win === null) {
    return 20 * zoom;
  }
  const rootPx = Number.parseFloat(win.getComputedStyle(win.document.documentElement).fontSize) || 16;
  return PAGE_BREAK_CHROME_REM * rootPx * zoom;
}

/** Pointer hit band for a top-level block, including the page-break gap in Pages view. */
export function blockPointerBandRect(view: EditorView, blockIndex: number): ClientBand | null {
  const blockEl = blockContentElement(view, blockIndex);
  if (blockEl === null) {
    return null;
  }
  const node = view.state.doc.child(blockIndex);
  const rect = blockEl.getBoundingClientRect();
  const top = rect.top;
  let bottom = rect.bottom;
  if (blockEl.classList.contains('table-block')) {
    const table = blockEl.querySelector('.obelisk-table');
    if (table instanceof HTMLElement) {
      bottom = Math.max(bottom, table.getBoundingClientRect().bottom);
    }
  }
  if (node.type.name === 'page_break' && pagesViewActive(view)) {
    bottom = top + pageBreakChromeHeightPx(blockEl);
  }
  return clientBand(rect.left, top, rect.width, bottom - top);
}

export function pageZoomFactorForView(view: EditorView): number {
  const region = view.dom.closest('.page-region');
  if (region instanceof HTMLElement) {
    return pageZoomFactor(region);
  }
  return pageZoomFactor(view.dom);
}

/** Top-level page break whose pointer band contains the point, if any. */
export function pageBreakIndexAtClientPoint(
  view: EditorView,
  clientX: number,
  clientY: number,
): number | null {
  if (!pagesViewActive(view)) {
    return null;
  }
  const { doc } = view.state;
  for (let index = 0; index < doc.childCount; index += 1) {
    if (doc.child(index).type.name !== 'page_break') {
      continue;
    }
    if (pointerOverBlockPointerBand(view, index, clientX, clientY)) {
      return index;
    }
  }
  return null;
}

export function pointerOverBlockPointerBand(
  view: EditorView,
  blockIndex: number,
  clientX: number,
  clientY: number,
  withSlack = false,
): boolean {
  const band = blockPointerBandRect(view, blockIndex);
  if (band === null || band.height <= 0 && view.state.doc.child(blockIndex).type.name !== 'page_break') {
    return false;
  }
  const blockEl = blockContentElement(view, blockIndex);
  const slack = withSlack && blockEl !== null && !blockEl.classList.contains('table-block') ? 16 : 0;
  return clientX >= band.left - slack
    && clientX <= band.right + slack
    && clientY >= band.top - slack
    && clientY <= band.bottom + slack;
}