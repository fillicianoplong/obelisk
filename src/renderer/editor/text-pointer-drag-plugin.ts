import { Plugin } from 'prosemirror-state';
import { TextSelection } from 'prosemirror-state';
import type { EditorView } from 'prosemirror-view';
import { placeCaretAroundColumn, placeListItemCaret, posAtCoordsForEditor } from './layout/page-pointer.js';
import { pointerHitsTextInk } from './layout/text-ink-pointer.js';
import { blockIndexAtPos, selectBlockByIndex } from './block-handle-plugin.js';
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
          if (!(event.target instanceof HTMLElement)) {
            return false;
          }
          if (event.target.closest(IGNORE_SELECTOR) !== null) {
            return false;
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
          if (hit !== null && textblockIndexAtPos(view, hit.pos) && !pointerHitsTextInk(view, event.clientX, event.clientY, hit.pos)) {
            const index = blockIndexAtPos(view.state.doc, hit.pos);
            const tr = selectBlockByIndex(view.state, index, false);
            if (tr !== null) {
              event.preventDefault();
              view.dispatch(tr.setMeta('pointer', true).setMeta('blockHandleKeep', true));
              view.focus();
              return true;
            }
          }
          if (hit === null || !textblockIndexAtPos(view, hit.pos)) {
            if (placeListItemCaret(view, event.clientX, event.clientY)) {
              event.preventDefault();
              return true;
            }
            return false;
          }
          let anchor = hit.pos;
          const { selection } = view.state;
          if (
            selection instanceof TextSelection
            && !selection.empty
            && selection.$from.parent.isTextblock
          ) {
            const $hit = view.state.doc.resolve(hit.pos);
            if ($hit.parent === selection.$from.parent && hit.pos >= selection.from && hit.pos <= selection.to) {
              anchor = selection.from;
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
            const range = extendCharacterSelection({ from: anchor, to: anchor }, next.pos);
            const selection = TextSelection.create(view.state.doc, range.anchor, range.head);
            if (!view.state.selection.eq(selection)) {
              const tr = view.state.tr.setSelection(selection).setMeta('pointer', true);
              view.dispatch(tr);
            }
          };
          const onUp = () => {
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