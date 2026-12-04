import { Plugin } from 'prosemirror-state';
import type { EditorView } from 'prosemirror-view';
import { applyGapCaretPointerClick, placeListItemCaret } from './layout/page-pointer.js';
import { blockIndexAtPos } from './block-handle-plugin.js';
import { resolveExitBlockClick } from './structured-block-caret.js';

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
        const index = blockIndexAtPos(view.state.doc, pos);
        const node = view.state.doc.child(index);
        if (node.isTextblock) {
          return false;
        }
        if (applyGapCaretPointerClick(view, event.clientX, event.clientY)) {
          return true;
        }
        return resolveExitBlockClick(view.state, pos, event.clientY, view);
      },
    },
  });
}