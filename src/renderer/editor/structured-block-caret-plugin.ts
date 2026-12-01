import { Plugin } from 'prosemirror-state';
import type { EditorView } from 'prosemirror-view';
import { applyGapCaretPointerClick } from './layout/page-pointer.js';
import { resolveExitBlockClick } from './structured-block-caret.js';

export function structuredBlockCaretPlugin(): Plugin {
  return new Plugin({
    props: {
      handleClick(view: EditorView, pos: number, event: MouseEvent) {
        if (event.button !== 0) {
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