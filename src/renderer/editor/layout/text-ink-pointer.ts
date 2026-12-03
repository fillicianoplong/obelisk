import type { EditorView } from 'prosemirror-view';
import { blockContentElement, blockIndexAtPos } from '../block-handle-plugin.js';

function paddingInsets(element: HTMLElement): { top: number; right: number; bottom: number; left: number } {
  const view = element.ownerDocument.defaultView;
  const style = view?.getComputedStyle(element);
  const read = (side: string) => Number.parseFloat(style?.getPropertyValue(side) ?? '') || 0;
  return {
    top: read('padding-top'),
    right: read('padding-right'),
    bottom: read('padding-bottom'),
    left: read('padding-left'),
  };
}

/** True when the pointer is on painted text (or list marker gutter), not block padding or trailing line gap. */
export function pointerHitsTextInk(view: EditorView, clientX: number, clientY: number, pos: number): boolean {
  const { doc } = view.state;
  const clamped = Math.max(0, Math.min(pos, doc.content.size));
  const $pos = doc.resolve(clamped);
  const blockIndex = blockIndexAtPos(doc, clamped);
  const blockEl = blockContentElement(view, blockIndex);
  if (blockEl === null) {
    return true;
  }
  if ($pos.parent.type.name === 'list_item' || $pos.parent.type.name === 'checklist_item') {
    return true;
  }
  if (!$pos.parent.isTextblock) {
    return false;
  }
  const rect = blockEl.getBoundingClientRect();
  const pad = paddingInsets(blockEl);
  const innerLeft = rect.left + pad.left;
  const innerRight = rect.right - pad.right;
  const innerTop = rect.top + pad.top;
  const innerBottom = rect.bottom - pad.bottom;
  if (clientX < innerLeft - 0.5 || clientX > innerRight + 0.5 || clientY < innerTop - 0.5 || clientY > innerBottom + 0.5) {
    return false;
  }
  try {
    const lineStart = $pos.start();
    const lineEnd = $pos.end();
    const startCoords = view.coordsAtPos(lineStart);
    const endCoords = view.coordsAtPos(lineEnd);
    const top = Math.min(startCoords.top, endCoords.top);
    const bottom = Math.max(startCoords.bottom, endCoords.bottom);
    if (clientY < top - 2 || clientY > bottom + 2) {
      return false;
    }
    const left = Math.min(startCoords.left, endCoords.left);
    const right = Math.max(startCoords.right, endCoords.right);
    return clientX >= left - 2 && clientX <= right + 2;
  } catch {
    return true;
  }
}