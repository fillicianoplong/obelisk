import { Plugin } from 'prosemirror-state';
import type { EditorView } from 'prosemirror-view';
import { applyGapCaretPointerClick, placeListItemCaret } from './layout/page-pointer.js';
import { blockIndexAtClientPoint, blockIndexAtPos, selectBlockByIndex } from './block-handle-plugin.js';
import { clearBlockGapCaret, isComplexBlockGapCaret, setBlockGapCaretAfter } from './block-gap-caret.js';
import { setTableSelection } from '../blocks/table/selection.js';
import { isCaretExitBlock, resolveExitBlockClick } from './structured-block-caret.js';

export function structuredBlockCaretPlugin(): Plugin {
  return new Plugin({
    props: {
      handleClick(view: EditorView, pos: number, event: MouseEvent) {
        if (event.button !== 0) {
          return false;
        }
        if (placeListItemCaret(view, event.clientX, event.clientY)) {
          return true;
        }
        const bandIndex = blockIndexAtClientPoint(view, event.clientX, event.clientY);
        if (bandIndex !== null && view.state.doc.child(bandIndex).type.name === 'page_break') {
          const tr = selectBlockByIndex(view.state, bandIndex, false);
          if (tr === null) {
            return false;
          }
          view.dispatch(tr.setMeta('pointer', true));
          view.focus();
          return true;
        }
        const index = blockIndexAtPos(view.state.doc, pos);
        const node = view.state.doc.child(index);
        if (node.type.name === 'page_break') {
          const tr = selectBlockByIndex(view.state, index, false);
          if (tr === null) {
            return false;
          }
          view.dispatch(tr.setMeta('pointer', true));
          view.focus();
          return true;
        }
        if (node.isTextblock) {
          return false;
        }
        if (applyGapCaretPointerClick(view, event.clientX, event.clientY)) {
          return true;
        }
        if (isComplexBlockGapCaret(node) || isCaretExitBlock(node)) {
          const target = event.target;
          if (target instanceof HTMLElement && target.closest('[data-table-cell], [data-nested-editable]') !== null) {
            return false;
          }
          let tr = clearBlockGapCaret(view.state.tr);
          if (node.type.name === 'structured_block' && node.attrs.blockType === 'table') {
            tr = setTableSelection(tr, null);
          }
          tr = setBlockGapCaretAfter(tr, index).setMeta('pointer', true);
          view.dispatch(tr);
          view.focus();
          return true;
        }
        return resolveExitBlockClick(view.state, pos, event.clientY, view);
      },
    },
  });
}