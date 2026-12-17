import { Plugin } from 'prosemirror-state';

/** Inline shape label editor hosted inside a diagram or canvas node view. */
export function inlineShapeTextFieldFocused(doc: Document): boolean {
  const active = doc.activeElement;
  return active instanceof HTMLElement && active.matches('.diagram-inline-text, .canvas-inline-text');
}

/** Keep document keymaps and handleTextInput away while a shape text field owns the caret. */
export function inlineShapeTextGuardPlugin(): Plugin {
  return new Plugin({
    props: {
      handleKeyDown(_view, event) {
        if (!inlineShapeTextFieldFocused(_view.dom.ownerDocument)) {
          return false;
        }
        event.stopPropagation();
        return true;
      },
      handleTextInput(view) {
        if (!inlineShapeTextFieldFocused(view.dom.ownerDocument)) {
          return false;
        }
        return true;
      },
    },
  });
}