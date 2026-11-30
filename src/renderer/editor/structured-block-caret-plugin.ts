import { Plugin } from 'prosemirror-state';
import type { EditorView } from 'prosemirror-view';
import { resolveExitBlockClick } from './structured-block-caret.js';

export function structuredBlockCaretPlugin(): Plugin {
  return new Plugin({
    props: {
      handleClick(view: EditorView, pos: number, event: MouseEvent) {
        if (event.button !== 0) {
          return false;
        }
        return resolveExitBlockClick(view.state, pos, event.clientY, view);
      },
    },
  });
}