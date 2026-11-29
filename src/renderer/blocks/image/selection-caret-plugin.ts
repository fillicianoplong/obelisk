import { Plugin } from 'prosemirror-state';
import type { EditorView } from 'prosemirror-view';
import { selectedImageBlockIndex } from './selection.js';

function syncHideCaret(view: EditorView): void {
  const root = view.dom;
  if (selectedImageBlockIndex(view.state) !== null) {
    root.setAttribute('data-hide-caret', 'image');
  } else if (root.getAttribute('data-hide-caret') === 'image') {
    root.removeAttribute('data-hide-caret');
  }
}

export function imageSelectionCaretPlugin(): Plugin {
  return new Plugin({
    view(view) {
      syncHideCaret(view);
      return {
        update(nextView) {
          syncHideCaret(nextView);
        },
      };
    },
  });
}