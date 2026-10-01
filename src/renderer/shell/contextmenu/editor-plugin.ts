import { Plugin, TextSelection } from 'prosemirror-state';
import type { EditorState } from 'prosemirror-state';
import type { EditorView } from 'prosemirror-view';
import {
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
  OPEN_GRIP_CONTEXT_MENU,
  dispatchContextMenuRequest,
  type OpenGripContextMenuDetail,
  type ContextMenuRestoreDetail,
} from './events.js';
import {
  paintTableSelectionInDom,
  setTableSelection,
  tableSelectionRange,
  tableSelectionState,
} from '../../blocks/table/selection.js';
import { proseBlockType, resolveContextTarget } from './target.js';

function clearNativeTextSelection(view: EditorView): void {
  view.dom.ownerDocument.getSelection()?.removeAllRanges();
}

function blockGripRestoreSelection(state: EditorState, blockIndex: number): {
  selectionAnchor: number;
  selectionHead: number;
} {
  const { selection } = state;
  if (selection instanceof TextSelection && selection.empty && selection.$from.index(0) === blockIndex) {
    return { selectionAnchor: selection.anchor, selectionHead: selection.head };
  }
  let pos = 0;
  for (let index = 0; index < blockIndex; index += 1) {
    pos += state.doc.child(index).nodeSize;
  }
  const inside = Math.min(pos + 1, Math.max(0, state.doc.content.size - 1));
  return { selectionAnchor: inside, selectionHead: inside };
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
  const address = { blockIndex, row, col };
  const range = tableSelectionRange(view.state);
  if (
    range !== null
    && range.blockIndex === blockIndex
    && row >= range.top
    && row <= range.bottom
    && col >= range.left
    && col <= range.right
  ) {
    return;
  }
  const current = tableSelectionState(view.state);
  if (
    current.anchor !== null
    && current.head !== null
    && current.anchor.blockIndex === blockIndex
    && (current.anchor.row !== current.head.row || current.anchor.col !== current.head.col)
  ) {
    view.dispatch(
      setTableSelection(view.state.tr, {
        active: address,
        anchor: current.anchor,
        head: current.head,
      }),
    );
    return;
  }
  view.dispatch(setTableSelection(view.state.tr, {
    active: address,
    anchor: address,
    head: address,
  }));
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
    clearNativeTextSelection(view);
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

function anchorFromBlockGrip(
  view: EditorView,
  domTarget: EventTarget | null,
  event?: MouseEvent,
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
  if (event instanceof MouseEvent) {
    return {
      blockIndex,
      clientX: event.clientX,
      clientY: event.clientY,
    };
  }
  const rect = handle.getBoundingClientRect();
  return {
    blockIndex,
    clientX: rect.left + rect.width / 2,
    clientY: rect.top + rect.height / 2,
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

function openEditorContextMenu(view: EditorView, tabId: string, event: MouseEvent): void {
  noteLiveSelection();
  try {
    const grip = anchorFromBlockGrip(view, event.target, event);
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
    let gripRestore: ReturnType<typeof blockGripRestoreSelection> | null = null;
    if (target.kind === 'block' && target.blockIndex !== null) {
      gripRestore = blockGripRestoreSelection(view.state, target.blockIndex);
    }
    if (target.kind === 'table-cell') {
      armTableCellSelection(view, event.target, target.blockIndex);
      view.dispatch(view.state.tr.setMeta('tableContextMenu', true));
      queueMicrotask(() => paintTableSelectionInDom(view.dom, view.state));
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
    if (gripRestore !== null) {
      target = { ...target, ...gripRestore };
    }
    lockGutterForBlockMenu(view, target);
    void publishContextMenu(view, { tabId, ...target });
  } catch {
    // Ignore bad hit targets so the renderer does not crash.
  }
}

export function contextMenuEditorPlugin(tabId: string) {
  return new Plugin({
    view(view) {
      const onTableCellContextMenu = (event: Event) => {
        if (!(event instanceof MouseEvent)) {
          return;
        }
        if (!(event.target instanceof HTMLElement)) {
          return;
        }
        if (event.target.closest('[data-table-cell]') === null) {
          return;
        }
        event.preventDefault();
        event.stopPropagation();
        openEditorContextMenu(view, tabId, event);
      };
      view.dom.addEventListener('contextmenu', onTableCellContextMenu, true);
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
        const restore = blockGripRestoreSelection(view.state, blockIndex);
        const tr = selectBlockByIndex(view.state, blockIndex, false);
        if (tr !== null) {
          view.dispatch(tr);
          clearNativeTextSelection(view);
        }
        const node = view.state.doc.child(blockIndex);
        lockBlockMenuGutter(view, blockIndex, 'context');
        void publishContextMenu(view, {
          tabId,
          kind: 'block',
          blockType: proseBlockType(node),
          blockIndex,
          clientX: event.clientX,
          clientY: event.clientY,
          keyboard: false,
          ...restore,
        });
      }
      view.dom.ownerDocument.addEventListener('contextmenu', onHandleContextMenu, true);
      function onOpenGripContextMenu(event: Event) {
        if (!(event instanceof CustomEvent)) {
          return;
        }
        const detail = event.detail as OpenGripContextMenuDetail;
        if (!Number.isInteger(detail.blockIndex) || detail.blockIndex < 0 || detail.blockIndex >= view.state.doc.childCount) {
          return;
        }
        const restoreBeforeBlock = blockGripRestoreSelection(view.state, detail.blockIndex);
        const tr = selectBlockByIndex(view.state, detail.blockIndex, false);
        if (tr !== null) {
          view.dispatch(tr);
          clearNativeTextSelection(view);
        }
        const node = view.state.doc.child(detail.blockIndex);
        lockBlockMenuGutter(view, detail.blockIndex, 'context');
        dispatchContextMenuRequest({
          tabId,
          kind: 'block',
          blockType: proseBlockType(node),
          blockIndex: detail.blockIndex,
          clientX: detail.clientX,
          clientY: detail.clientY,
          keyboard: detail.keyboard,
          selectionAnchor: detail.selectionAnchor ?? restoreBeforeBlock.selectionAnchor,
          selectionHead: detail.selectionHead ?? restoreBeforeBlock.selectionHead,
          spelling: null,
        });
      }
      view.dom.addEventListener(OPEN_GRIP_CONTEXT_MENU, onOpenGripContextMenu);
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
          view.dom.removeEventListener('contextmenu', onTableCellContextMenu, true);
          view.dom.ownerDocument.removeEventListener('contextmenu', onHandleContextMenu, true);
          view.dom.removeEventListener(OPEN_GRIP_CONTEXT_MENU, onOpenGripContextMenu);
          pageRegion?.removeEventListener('contextmenu', onPageRegionContextMenu, true);
          window.removeEventListener(CONTEXT_MENU_RESTORE_FOCUS, onRestore);
        },
      };
    },
    props: {
      handleDOMEvents: {
        contextmenu(view, event) {
          if (!(event instanceof MouseEvent)) {
            return false;
          }
          if (event.target instanceof HTMLElement && event.target.closest('[data-table-cell]') !== null) {
            return true;
          }
          openEditorContextMenu(view, tabId, event);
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