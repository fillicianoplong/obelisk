import { Plugin, TextSelection } from 'prosemirror-state';
import type { EditorView } from 'prosemirror-view';
import {
  blockPosAtIndex,
  lockBlockMenuGutter,
  selectBlockByIndex,
  selectedBlockRange,
  textSelectionForEditorPointer,
  textSelectionFromDocumentCoords,
} from '../../editor/block-handle-plugin.js';
import { posAtCoordsForEditor } from '../../editor/layout/page-pointer.js';
import { suggestWord } from '../../editor/spell/client.js';
import { spanAt, wordSpans } from '../../editor/spell/ranges.js';
import { spellcheckEnabled } from '../../editor/spellcheck-mode.js';
import { noteLiveSelection } from '../menus/live-editor.js';
import { resetPageFocusToPointer } from '../page-focus.js';
import type { SpellingTarget } from '../spellcheck/context.js';
import {
  CONTEXT_MENU_RESTORE_FOCUS,
  dispatchContextMenuRequest,
  type ContextMenuRestoreDetail,
} from './events.js';
import { setTableSelection } from '../../blocks/table/selection.js';
import { proseBlockType, resolveContextTarget } from './target.js';

function clearNativeTextSelection(view: EditorView): void {
  view.dom.ownerDocument.getSelection()?.removeAllRanges();
}

function armTableCellSelection(
  view: EditorView,
  domTarget: EventTarget | null,
  blockIndex: number | null,
): void {
  if (blockIndex === null || !(domTarget instanceof HTMLElement)) {
    return;
  }
  const cell = domTarget.closest('[data-table-cell]');
  if (!(cell instanceof HTMLElement)) {
    return;
  }
  const row = Number(cell.dataset.row);
  const col = Number(cell.dataset.col);
  if (!Number.isInteger(row) || !Number.isInteger(col)) {
    return;
  }
  view.dispatch(setTableSelection(view.state.tr, { blockIndex, row, col }));
}

export async function publishContextMenu(
  view: EditorView,
  detail: Omit<Parameters<typeof dispatchContextMenuRequest>[0], 'spelling'>,
): Promise<void> {
  let spelling: SpellingTarget | null = null;
  if (spellcheckEnabled()) {
    const span = spanAt(wordSpans(view.state.doc), view.state.selection.head);
    if (span !== null) {
      const result = await suggestWord(span.word);
      if (result !== null && result.status === 'ok' && result.misspelled) {
        spelling = { word: span.word, suggestions: result.suggestions.slice(0, 5) };
      }
    }
  }
  dispatchContextMenuRequest({ ...detail, spelling });
}

/**
 * A right-click inside selected text keeps the selection, as in Word and Google Docs,
 * so Cut, Copy, and Link act on what was selected.
 */
export function pointerInsideTextSelection(view: EditorView, event: MouseEvent): boolean {
  const { selection } = view.state;
  if (selection.empty || !(selection instanceof TextSelection)) {
    return false;
  }
  let hit: { pos: number; inside: number } | null;
  try {
    hit = posAtCoordsForEditor(view, event.clientX, event.clientY);
  } catch {
    hit = null;
  }
  const posInside = hit !== null && hit.pos >= selection.from && hit.pos <= selection.to;
  // The editor range and the painted boxes can disagree for a moment after a drag
  // or a double-click. Either one is enough to keep the selection.
  if (posInside) {
    return true;
  }
  const domSelection = view.dom.ownerDocument.getSelection();
  if (domSelection === null || domSelection.rangeCount === 0) {
    return false;
  }
  const rects = [...domSelection.getRangeAt(0).getClientRects()];
  return rects.some((rect) => (
    event.clientX >= rect.left - 2 && event.clientX <= rect.right + 2
    && event.clientY >= rect.top - 2 && event.clientY <= rect.bottom + 2
  ));
}

function anchorFromKeyboard(view: EditorView): { x: number; y: number } {
  try {
    const head = view.coordsAtPos(view.state.selection.head);
    return { x: head.left, y: head.bottom };
  } catch {
    const rect = view.dom.getBoundingClientRect();
    return { x: rect.left + rect.width / 2, y: rect.top + 48 };
  }
}

function restoreEditorAfterContextMenu(view: EditorView, detail: ContextMenuRestoreDetail): void {
  if (!detail.keepSelection) {
    const { doc } = view.state;
    const anchor = Math.max(0, Math.min(detail.selectionAnchor, doc.content.size));
    const head = Math.max(0, Math.min(detail.selectionHead, doc.content.size));
    view.dispatch(view.state.tr.setSelection(textSelectionFromDocumentCoords(doc, anchor, head)));
  }
  const active = view.dom.ownerDocument.activeElement;
  if (active instanceof HTMLElement && active !== view.dom && !view.dom.contains(active)) {
    active.blur();
  }
  resetPageFocusToPointer(view.dom);
  view.focus();
  resetPageFocusToPointer(view.dom);
  queueMicrotask(() => {
    resetPageFocusToPointer(view.dom);
  });
  view.dom.ownerDocument.defaultView?.requestAnimationFrame(() => {
    if (!view.isDestroyed) {
      resetPageFocusToPointer(view.dom);
    }
  });
}

/**
 * A right-click menu keeps its block's add and grip controls showing until it closes.
 * The menu opens under the pointer, so without the lock the editor's mouseleave
 * would hide them. Only the block menu gives the grip its pressed look.
 */
function blockContextMenuAnchor(
  view: EditorView,
  blockIndex: number,
  gripRect: DOMRect,
): { clientX: number; clientY: number } {
  const pos = blockPosAtIndex(view.state.doc, blockIndex) + 1;
  const blockEl = view.nodeDOM(pos);
  if (blockEl instanceof HTMLElement) {
    const blockRect = blockEl.getBoundingClientRect();
    return {
      clientX: gripRect.right,
      clientY: blockRect.bottom + 10,
    };
  }
  return {
    clientX: gripRect.right,
    clientY: gripRect.bottom,
  };
}

function anchorFromBlockGrip(
  view: EditorView,
  domTarget: EventTarget | null,
): { blockIndex: number; clientX: number; clientY: number } | null {
  if (!(domTarget instanceof HTMLElement)) {
    return null;
  }
  const handle = domTarget.closest('.block-handle');
  if (handle === null) {
    return null;
  }
  const blockIndex = Number(handle.getAttribute('data-block-index'));
  if (!Number.isInteger(blockIndex) || blockIndex < 0 || blockIndex >= view.state.doc.childCount) {
    return null;
  }
  const rect = handle.getBoundingClientRect();
  const anchor = blockContextMenuAnchor(view, blockIndex, rect);
  return {
    blockIndex,
    clientX: anchor.clientX,
    clientY: anchor.clientY,
  };
}

function lockGutterForBlockMenu(
  view: EditorView,
  target: { kind: string; blockIndex: number | null; keyboard: boolean },
): void {
  // Shift+F10 on text has no pointer on the block, so only its block menu shows the controls.
  if (target.blockIndex !== null && (target.kind === 'block' || !target.keyboard)) {
    lockBlockMenuGutter(view, target.blockIndex, 'context', target.kind === 'block' ? 'grip' : null);
  }
}

export function contextMenuEditorPlugin(tabId: string) {
  return new Plugin({
    view(view) {
      function onRestore(event: Event) {
        if (!(event instanceof CustomEvent)) {
          return;
        }
        const detail = event.detail as ContextMenuRestoreDetail;
        if (detail.tabId !== tabId) {
          return;
        }
        lockBlockMenuGutter(view, null, 'context');
        restoreEditorAfterContextMenu(view, detail);
      }
      function onHandleContextMenu(event: MouseEvent) {
        if (!(event.target instanceof HTMLElement)) {
          return;
        }
        const handle = event.target.closest('.block-handle');
        if (handle === null) {
          return;
        }
        event.preventDefault();
        event.stopPropagation();
        const blockIndex = Number(handle.getAttribute('data-block-index'));
        if (!Number.isInteger(blockIndex)) {
          return;
        }
        const tr = selectBlockByIndex(view.state, blockIndex, false);
        if (tr !== null) {
          view.dispatch(tr);
          clearNativeTextSelection(view);
        }
        const node = view.state.doc.child(blockIndex);
        lockBlockMenuGutter(view, blockIndex, 'context');
        const rect = handle.getBoundingClientRect();
        const anchor = blockContextMenuAnchor(view, blockIndex, rect);
        const selection = { selectionAnchor: view.state.selection.anchor, selectionHead: view.state.selection.head };
        void publishContextMenu(view, {
          tabId,
          kind: 'block',
          blockType: proseBlockType(node),
          blockIndex,
          clientX: anchor.clientX,
          clientY: anchor.clientY,
          keyboard: false,
          ...selection,
        });
      }
      view.dom.ownerDocument.addEventListener('contextmenu', onHandleContextMenu, true);
      function openContextMenuAtPointer(
        clientX: number,
        clientY: number,
        domTarget: EventTarget | null,
      ): void {
        try {
          const target = resolveContextTarget(view, clientX, clientY, domTarget, false);
          if (target.kind === 'table-cell') {
            armTableCellSelection(view, domTarget, target.blockIndex);
          } else if (target.kind === 'block' && target.blockIndex !== null) {
            const tr = selectBlockByIndex(view.state, target.blockIndex, false);
            if (tr !== null) {
              view.dispatch(tr);
              clearNativeTextSelection(view);
            }
          }
          lockGutterForBlockMenu(view, target);
          void publishContextMenu(view, { tabId, ...target });
        } catch {
          // Keep the editor alive if targeting fails for an odd hit target.
        }
      }
      function onPageRegionContextMenu(event: Event) {
        if (!(event instanceof MouseEvent)) {
          return;
        }
        if (!(event.target instanceof Node) || view.dom.contains(event.target)) {
          return;
        }
        const region = view.dom.closest('.page-region');
        if (!(region instanceof HTMLElement) || !region.contains(event.target)) {
          return;
        }
        event.preventDefault();
        event.stopPropagation();
        if (selectedBlockRange(view.state) === null) {
          view.dispatch(textSelectionForEditorPointer(view, event));
        }
        openContextMenuAtPointer(event.clientX, event.clientY, event.target);
      }
      const pageRegion = view.dom.closest('.page-region');
      pageRegion?.addEventListener('contextmenu', onPageRegionContextMenu, true);
      window.addEventListener(CONTEXT_MENU_RESTORE_FOCUS, onRestore);
      return {
        destroy() {
          view.dom.ownerDocument.removeEventListener('contextmenu', onHandleContextMenu, true);
          pageRegion?.removeEventListener('contextmenu', onPageRegionContextMenu, true);
          window.removeEventListener(CONTEXT_MENU_RESTORE_FOCUS, onRestore);
        },
      };
    },
    props: {
      handleDOMEvents: {
        contextmenu(view, event) {
          noteLiveSelection();
          try {
            const grip = anchorFromBlockGrip(view, event.target);
            let target = resolveContextTarget(view, event.clientX, event.clientY, event.target, false);
            if (grip !== null) {
              const node = view.state.doc.child(grip.blockIndex);
              target = {
                ...target,
                kind: 'block',
                blockType: proseBlockType(node),
                blockIndex: grip.blockIndex,
                clientX: grip.clientX,
                clientY: grip.clientY,
              };
            }
            if (target.kind === 'table-cell') {
              armTableCellSelection(view, event.target, target.blockIndex);
            } else if (target.kind === 'block' && target.blockIndex !== null) {
              const tr = selectBlockByIndex(view.state, target.blockIndex, false);
              if (tr !== null) {
                view.dispatch(tr);
                clearNativeTextSelection(view);
              }
            } else if (selectedBlockRange(view.state) === null && !pointerInsideTextSelection(view, event)) {
              try {
                view.dispatch(textSelectionForEditorPointer(view, event));
              } catch {
                // Selection at block edges can fail; still open a context target.
              }
            }
            lockGutterForBlockMenu(view, target);
            void publishContextMenu(view, { tabId, ...target });
          } catch {
            // Ignore bad hit targets so the renderer does not crash.
          }
          return true;
        },
      },
      handleKeyDown(view, event) {
        const isShiftF10 = event.key === 'F10' && event.shiftKey && !event.altKey && !event.ctrlKey && !event.metaKey;
        const isMenuKey = event.key === 'ContextMenu' || event.code === 'ContextMenu';
        if (!isShiftF10 && !isMenuKey) {
          return false;
        }
        event.preventDefault();
        noteLiveSelection();
        const anchor = anchorFromKeyboard(view);
        const target = resolveContextTarget(view, anchor.x, anchor.y, null, true);
        lockGutterForBlockMenu(view, target);
        void publishContextMenu(view, { tabId, ...target });
        return true;
      },
    },
  });
}