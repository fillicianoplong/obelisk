import { NodeSelection } from 'prosemirror-state';
import type { EditorView } from 'prosemirror-view';
import { blockPosAtIndex } from '../../editor/block-handle-plugin.js';

function drawingBlockStartPos(view: EditorView, block: HTMLElement): number | null {
  const { doc } = view.state;
  for (let index = 0; index < doc.childCount; index += 1) {
    const node = doc.child(index);
    if (node.type.name !== 'structured_block' || node.attrs.blockType !== 'drawing') {
      continue;
    }
    const pos = blockPosAtIndex(doc, index);
    const dom = view.nodeDOM(pos);
    if (dom === block) {
      return pos;
    }
    if (dom instanceof Node && (block.contains(dom) || dom.contains(block))) {
      return pos;
    }
  }
  return null;
}

/** Select a drawing block from viewport coordinates (works with synthetic DevTools mouse). */
export function selectDrawingBlockAtClientPoint(
  view: EditorView,
  clientX: number,
  clientY: number,
): boolean {
  const doc = view.dom.ownerDocument;
  const hit = doc.elementFromPoint(clientX, clientY);
  if (!(hit instanceof Element)) {
    return false;
  }
  const drawingBlock = hit.closest('.drawing-block');
  if (!(drawingBlock instanceof HTMLElement) || !view.dom.contains(drawingBlock)) {
    return false;
  }
  const pos = drawingBlockStartPos(view, drawingBlock);
  if (pos === null) {
    return false;
  }
  const node = view.state.doc.nodeAt(pos);
  if (node === null || node.type.name !== 'structured_block' || node.attrs.blockType !== 'drawing') {
    return false;
  }
  const current = view.state.selection;
  if (current instanceof NodeSelection && current.from === pos) {
    return true;
  }
  view.dispatch(
    view.state.tr.setSelection(NodeSelection.create(view.state.doc, pos)).setMeta('pointer', true),
  );
  return true;
}