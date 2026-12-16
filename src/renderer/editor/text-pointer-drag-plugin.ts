import { Plugin } from 'prosemirror-state';
import { TextSelection } from 'prosemirror-state';
import type { EditorView } from 'prosemirror-view';
import {
  dispatchCollapsedTextSelection,
  placeCaretAroundColumn,
  placeListItemCaret,
  posAtCoordsForEditor,
  textblockBlankCaretPos,
} from './layout/page-pointer.js';
import { extendCharacterSelection } from './select-word.js';

const DRAG_PX = 4;

const IGNORE_SELECTOR = '.block-handle, .bubble, .block-menu, [data-region="context-menu"], .slash-menu';

function textblockIndexAtPos(view: EditorView, pos: number): boolean {
  const resolved = view.state.doc.resolve(Math.max(0, Math.min(pos, view.state.doc.content.size)));
  return resolved.parent.isTextblock;
}

export function textPointerDragPlugin(): Plugin {
  return new Plugin({
    props: {
      handleDOMEvents: {
        mousedown(view, event) {
          if (event.button !== 0 || event.shiftKey || event.altKey || event.ctrlKey || event.metaKey) {
            return false;
          }
          // Double-click and triple-click own the drag. A character drag here
          // would replace a whole-line extension.
          if (event.detail >= 2) {
            return false;
          }
          if (!(event.target instanceof HTMLElement)) {
            return false;
          }
          if (event.target.closest(IGNORE_SELECTOR) !== null) {
            return false;
          }
          const nestedField = event.target.closest('[data-nested-editable]');
          if (nestedField instanceof HTMLElement && view.dom.contains(nestedField)) {
            // The browser has to place the caret. preventDefault would leave
            // the page sheet as the editing host.
            nestedField.focus();
            return true;
          }
          if (placeCaretAroundColumn(view, event)) {
            event.preventDefault();
            return true;
          }
          let hit: ReturnType<typeof posAtCoordsForEditor>;
          try {
            hit = posAtCoordsForEditor(view, event.clientX, event.clientY);
          } catch {
            return false;
          }
          const blankAnchor = hit !== null
            ? textblockBlankCaretPos(view, event.clientX, event.clientY, hit.pos)
            : null;
          const anchor = blankAnchor ?? hit?.pos;
          if (hit === null || anchor === undefined || (!textblockIndexAtPos(view, anchor) && blankAnchor === null)) {
            if (placeListItemCaret(view, event.clientX, event.clientY)) {
              event.preventDefault();
              return true;
            }
            return false;
          }
          const { selection } = view.state;
          let dragAnchor = anchor;
          if (
            blankAnchor === null
            && selection instanceof TextSelection
            && !selection.empty
            && selection.$from.parent.isTextblock
          ) {
            const $hit = view.state.doc.resolve(anchor);
            if ($hit.parent === selection.$from.parent && anchor >= selection.from && anchor <= selection.to) {
              dragAnchor = selection.from;
            }
          }
          const doc = view.dom.ownerDocument;
          const startX = event.clientX;
          const startY = event.clientY;
          let dragging = false;
          const onMove = (move: MouseEvent) => {
            if (view.isDestroyed || move.buttons === 0) {
              cleanup();
              return;
            }
            if (!dragging) {
              if (Math.abs(move.clientX - startX) <= DRAG_PX && Math.abs(move.clientY - startY) <= DRAG_PX) {
                return;
              }
              dragging = true;
            }
            move.preventDefault();
            let next: ReturnType<typeof posAtCoordsForEditor>;
            try {
              next = posAtCoordsForEditor(view, move.clientX, move.clientY);
            } catch {
              return;
            }
            if (next === null) {
              return;
            }
            const range = extendCharacterSelection({ from: dragAnchor, to: dragAnchor }, next.pos);
            const nextSelection = TextSelection.create(view.state.doc, range.anchor, range.head);
            if (!view.state.selection.eq(nextSelection)) {
              const tr = view.state.tr.setSelection(nextSelection).setMeta('pointer', true);
              view.dispatch(tr);
            }
          };
          const onUp = () => {
            if (!dragging && blankAnchor !== null) {
              dispatchCollapsedTextSelection(view, blankAnchor);
            }
            cleanup();
          };
          const cleanup = () => {
            doc.removeEventListener('mousemove', onMove, true);
            doc.removeEventListener('mouseup', onUp, true);
          };
          doc.addEventListener('mousemove', onMove, true);
          doc.addEventListener('mouseup', onUp, true);
          if (placeListItemCaret(view, event.clientX, event.clientY)) {
            event.preventDefault();
            return true;
          }
          return false;
        },
      },
    },
  });
}