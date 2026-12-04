import { Plugin } from 'prosemirror-state';
import type { EditorView } from 'prosemirror-view';
import { selectDrawingBlockAtClientPoint } from './pointer-selection.js';

function fromPointerEvent(view: EditorView, event: MouseEvent): boolean {
  if (event.button !== 0) {
    return false;
  }
  if (!Number.isFinite(event.clientX) || !Number.isFinite(event.clientY)) {
    return false;
  }
  return selectDrawingBlockAtClientPoint(view, event.clientX, event.clientY);
}

export function drawingPointerSelectionPlugin(): Plugin {
  return new Plugin({
    view(view) {
      const onPointer = (event: Event) => {
        if (!(event instanceof MouseEvent) || event.button !== 0) {
          return;
        }
        if (event.type !== 'mousedown' && event.type !== 'click') {
          return;
        }
        const hit = view.dom.ownerDocument.elementFromPoint(event.clientX, event.clientY);
        if (hit === null || !(hit instanceof Node) || !view.dom.contains(hit)) {
          return;
        }
        if (!fromPointerEvent(view, event)) {
          return;
        }
        event.preventDefault();
        event.stopPropagation();
      };
      const doc = view.dom.ownerDocument;
      doc.addEventListener('mousedown', onPointer, true);
      doc.addEventListener('click', onPointer, true);
      return {
        destroy() {
          doc.removeEventListener('mousedown', onPointer, true);
          doc.removeEventListener('click', onPointer, true);
        },
      };
    },
    props: {
      handleDOMEvents: {
        mousedown(view, event) {
          if (!(event instanceof MouseEvent)) {
            return false;
          }
          return fromPointerEvent(view, event);
        },
        click(view, event) {
          if (!(event instanceof MouseEvent)) {
            return false;
          }
          return fromPointerEvent(view, event);
        },
      },
    },
  });
}