import { Plugin, TextSelection } from 'prosemirror-state';
import { isNodeSelection } from '../../editor/selection-kind.js';
import type { EditorState } from 'prosemirror-state';
import type { EditorView } from 'prosemirror-view';
import {
  blockHandlePluginKey,
  blockHandleState,
  emptyBlockHandleState,
  lockBlockMenuGutter,
  applyGripBlockSelection,
  selectBlockByIndex,
  selectedBlockIndices,
  selectedBlockRange,
  stashContextMenuBlockIndices,
  textSelectionForEditorPointer,
  textSelectionFromDocumentCoords,
} from '../../editor/block-handle-plugin.js';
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
  requestContextMenuDismiss,
  type OpenGripContextMenuDetail,
  type ContextMenuRestoreDetail,
} from './events.js';
import {
  paintTableSelectionInDom,
  setTableSelection,
  tableSelectionRange,
  tableSelectionState,
} from '../../blocks/table/selection.js';
import { scheduleFrame } from '../../blocks/bubble/schedule-frame.js';
import { markPreventEditorScrollToSelection } from '../../editor/selection-scroll.js';
import { doubleClickedWordRange } from '../../editor/select-word.js';
import { imageBlockIndexFromDom, insertSideForBlock, pointerInTextContent, pointerOpensBlockMenu, proseBlockType, resolveContextTarget, resolveMenuKind } from './target.js';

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

function menuEventElement(target: EventTarget | null): HTMLElement | null {
  if (target instanceof HTMLElement) {
    return target;
  }
  if (target instanceof Node && target.parentElement instanceof HTMLElement) {
    return target.parentElement;
  }
  return null;
}

function armTableCellSelection(
  view: EditorView,
  domTarget: EventTarget | null,
  blockIndex: number | null,
): void {
  const element = menuEventElement(domTarget);
  if (blockIndex === null || element === null) {
    return;
  }
  const cell = element.closest('[data-table-cell]');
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
  let raw: { pos: number } | null;
  try {
    raw = view.posAtCoords({ left: event.clientX, top: event.clientY });
  } catch {
    raw = null;
  }
  // Gap remapping is for placing a caret, not for deciding whether this click
  // is inside the selection the menu should keep.
  if (raw !== null && raw.pos >= selection.from && raw.pos <= selection.to) {
    return true;
  }
  const domSelection = view.dom.ownerDocument.getSelection();
  if (domSelection === null || domSelection.rangeCount === 0 || domSelection.isCollapsed) {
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

function collapsedCaretInBlock(view: EditorView, blockIndex: number): TextSelection | null {
  if (blockIndex < 0 || blockIndex >= view.state.doc.childCount) {
    return null;
  }
  let pos = 0;
  for (let index = 0; index < blockIndex; index += 1) {
    pos += view.state.doc.child(index).nodeSize;
  }
  const node = view.state.doc.child(blockIndex);
  const inside = Math.min(pos + 1, pos + node.nodeSize - 1);
  try {
    return TextSelection.create(view.state.doc, inside);
  } catch {
    return null;
  }
}

function restoreEditorAfterContextMenu(view: EditorView, detail: ContextMenuRestoreDetail): void {
  const grip = detail.gripBlockIndices;
  if (grip !== undefined && grip.length > 1) {
    const prior = blockHandleState(view.state);
    const anchor = grip[grip.length - 1] ?? grip[0];
    const tr = applyGripBlockSelection(view.state.tr, grip, anchor ?? null, prior);
    view.dispatch(tr.setMeta('addToHistory', false));
    paintTableSelectionInDom(view.dom, view.state);
    view.dom.focus({ preventScroll: true });
    return;
  }
  if (!detail.keepSelection) {
    const { doc } = view.state;
    const anchor = Math.max(0, Math.min(detail.selectionAnchor, doc.content.size));
    const head = Math.max(0, Math.min(detail.selectionHead, doc.content.size));
    let tr = view.state.tr.setSelection(textSelectionFromDocumentCoords(doc, anchor, head));
    const drag = blockHandleState(view.state).drag;
    tr = tr.setMeta(blockHandlePluginKey, drag === null ? emptyBlockHandleState() : { ...emptyBlockHandleState(), drag });
    view.dispatch(tr);
    clearNativeTextSelection(view);
    const { selection } = view.state;
    if (isNodeSelection(selection) || !selection.empty) {
      const blockIndex = isNodeSelection(selection)
        ? selection.$from.index(0)
        : selection.$from.index(0);
      const caret = collapsedCaretInBlock(view, blockIndex);
      if (caret !== null) {
        view.dispatch(view.state.tr.setSelection(caret).setMeta('addToHistory', false));
      }
    }
  }
  paintTableSelectionInDom(view.dom, view.state);
  const active = view.dom.ownerDocument.activeElement;
  if (active instanceof HTMLElement && active !== view.dom && !view.dom.contains(active)) {
    active.blur();
  }
  resetPageFocusToPointer(view.dom);
  view.dom.focus({ preventScroll: true });
  resetPageFocusToPointer(view.dom);
  queueMicrotask(() => {
    resetPageFocusToPointer(view.dom);
  });
  scheduleFrame(view.dom.ownerDocument, () => {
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
  fromGrip: boolean,
): void {
  // Shift+F10 on text has no pointer on the block, so only its block menu shows the controls.
  if (
    target.blockIndex !== null
    && (target.kind === 'block' || target.kind === 'table-cell' || !target.keyboard)
  ) {
    lockBlockMenuGutter(view, target.blockIndex, 'context', fromGrip ? 'grip' : null);
  }
}

function multiBlockSelectionIncludes(state: EditorState, blockIndex: number): boolean {
  const indices = selectedBlockIndices(state);
  return indices.length > 1 && indices.includes(blockIndex);
}

function multiBlockGripIncludes(indices: readonly number[], blockIndex: number): boolean {
  return indices.length > 1 && indices.includes(blockIndex);
}

/** A right-click must not let Chromium collapse the text selection before the menu reads it. */
let heldTextSelection: { anchor: number; head: number } | null = null;

function rememberTextSelection(view: EditorView, event: MouseEvent): void {
  const selection = view.state.selection;
  if (event.button === 2 && !pointerOpensBlockMenu(event.target)) {
    const word = doubleClickedWordRange();
    if (word !== null) {
      heldTextSelection = { anchor: word.from, head: word.to };
      event.preventDefault();
      return;
    }
    if (selection instanceof TextSelection && !selection.empty) {
      heldTextSelection = { anchor: selection.anchor, head: selection.head };
      event.preventDefault();
      return;
    }
  }
  if (event.button === 0) {
    heldTextSelection = null;
  }
}

function restoreHeldTextSelection(view: EditorView): void {
  const held = heldTextSelection;
  if (held === null) {
    return;
  }
  const selection = view.state.selection;
  if (
    selection instanceof TextSelection
    && selection.anchor === held.anchor
    && selection.head === held.head
  ) {
    return;
  }
  try {
    const next = TextSelection.create(view.state.doc, held.anchor, held.head);
    view.dispatch(
      markPreventEditorScrollToSelection(view.state.tr.setSelection(next).setMeta('pointer', true))
        .setMeta('uiEvent', 'contextmenu'),
    );
  } catch {
    heldTextSelection = null;
  }
}

function openEditorContextMenu(view: EditorView, tabId: string, event: MouseEvent): void {
  event.preventDefault();
  restoreHeldTextSelection(view);
  view.dom.ownerDocument.querySelectorAll('.block-gutter-tooltip').forEach((tip) => {
    if (tip instanceof HTMLElement) {
      tip.dataset.open = 'false';
    }
  });
  noteLiveSelection();
  try {
    const gripBeforeOpen = selectedBlockIndices(view.state);
    const grip = anchorFromBlockGrip(view, event.target, event);
    const inTextContent = pointerInTextContent(event.target) && grip === null;
    let target = resolveContextTarget(view, event.clientX, event.clientY, event.target, false);
    if (grip !== null) {
      const node = view.state.doc.child(grip.blockIndex);
      const blockType = proseBlockType(node);
      const kind = resolveMenuKind(view.state, blockType, event.target, false);
      target = {
        ...target,
        kind,
        blockType,
        blockIndex: grip.blockIndex,
        clientX: grip.clientX,
        clientY: grip.clientY,
        insertSide: insertSideForBlock(view, grip.blockIndex, grip.clientY),
      };
    }
    let gripRestore: ReturnType<typeof blockGripRestoreSelection> | null = null;
    if (grip !== null && target.kind === 'block' && target.blockIndex !== null) {
      gripRestore = blockGripRestoreSelection(view.state, target.blockIndex);
    }
    if (target.kind === 'table-cell') {
      armTableCellSelection(view, event.target, target.blockIndex);
      view.dispatch(view.state.tr.setMeta('tableContextMenu', true));
      queueMicrotask(() => paintTableSelectionInDom(view.dom, view.state));
    } else if (
      gripBeforeOpen.length <= 1
      && target.kind === 'block'
      && target.blockIndex !== null
      && !multiBlockGripIncludes(gripBeforeOpen, target.blockIndex)
    ) {
      const tr = selectBlockByIndex(view.state, target.blockIndex, false);
      if (tr !== null) {
        view.dispatch(markPreventEditorScrollToSelection(tr.setMeta('pointer', true)).setMeta('uiEvent', 'contextmenu'));
        clearNativeTextSelection(view);
      }
    } else if (
      gripBeforeOpen.length <= 1
      && target.blockIndex !== null
      && imageBlockIndexFromDom(view, event.target) === target.blockIndex
      && !multiBlockGripIncludes(gripBeforeOpen, target.blockIndex)
      && !inTextContent
    ) {
      const tr = selectBlockByIndex(view.state, target.blockIndex, false);
      if (tr !== null) {
        view.dispatch(markPreventEditorScrollToSelection(tr.setMeta('pointer', true)).setMeta('uiEvent', 'contextmenu'));
        clearNativeTextSelection(view);
      }
    } else if (
      heldTextSelection === null
      && gripBeforeOpen.length === 0
      && selectedBlockRange(view.state) === null
      && !pointerInsideTextSelection(view, event)
      && !(target.blockIndex !== null && multiBlockGripIncludes(gripBeforeOpen, target.blockIndex))
    ) {
      try {
        view.dispatch(textSelectionForEditorPointer(view, event));
      } catch {
        // Selection at block edges can fail; still open a context target.
      }
    }
    if (grip !== null && gripRestore !== null) {
      target = { ...target, ...gripRestore };
    }
    lockGutterForBlockMenu(view, target, grip !== null);
    const gripBlockIndices = gripBeforeOpen.length > 1
      ? gripBeforeOpen
      : selectedBlockIndices(view.state);
    stashContextMenuBlockIndices(
      view,
      gripBlockIndices.length > 0 ? gripBlockIndices : undefined,
    );
    void publishContextMenu(view, {
      tabId,
      ...target,
      screenX: event.screenX,
      screenY: event.screenY,
      ...(gripBlockIndices.length > 0 ? { gripBlockIndices } : {}),
    });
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
        const element = menuEventElement(event.target);
        if (element === null || element.closest('[data-table-cell]') === null) {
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
        heldTextSelection = null;
        restoreEditorAfterContextMenu(view, detail);
      }
      function onOpenGripContextMenu(event: Event) {
        if (!(event instanceof CustomEvent)) {
          return;
        }
        const detail = event.detail as OpenGripContextMenuDetail;
        if (
          view.isDestroyed
          || !Number.isInteger(detail.blockIndex)
          || detail.blockIndex < 0
          || detail.blockIndex >= view.state.doc.childCount
        ) {
          return;
        }
        const gripBeforeOpen = selectedBlockIndices(view.state);
        const restoreBeforeBlock = blockGripRestoreSelection(view.state, detail.blockIndex);
        const node = view.state.doc.child(detail.blockIndex);
        const blockType = proseBlockType(node);
        // A text selection would otherwise open the text menu, which adds Paste as plain text.
        const gripDom = detail.keyboard
          ? null
          : view.dom.ownerDocument.querySelector('.block-gutter-grip');
        let kind = resolveMenuKind(view.state, blockType, gripDom, detail.keyboard);
        if (blockType === 'table') {
          kind = 'table-cell';
        } else if (kind === 'text') {
          // The grip opens the block menu. A text selection must not add Paste as plain text.
          kind = 'block';
        }
        if (
          gripBeforeOpen.length <= 1
          && kind === 'block'
          && blockType !== 'image'
          && !multiBlockSelectionIncludes(view.state, detail.blockIndex)
        ) {
          const tr = selectBlockByIndex(view.state, detail.blockIndex, false);
          if (tr !== null) {
            view.dispatch(markPreventEditorScrollToSelection(tr.setMeta('pointer', true)).setMeta('uiEvent', 'contextmenu'));
            clearNativeTextSelection(view);
          }
        }
        lockBlockMenuGutter(view, detail.blockIndex, 'context', 'grip');
        const gripBlockIndices = gripBeforeOpen.length > 1
          ? gripBeforeOpen
          : selectedBlockIndices(view.state);
        stashContextMenuBlockIndices(
          view,
          gripBlockIndices.length > 0 ? gripBlockIndices : undefined,
        );
        dispatchContextMenuRequest({
          tabId,
          kind,
          blockType,
          blockIndex: detail.blockIndex,
          clientX: detail.clientX,
          clientY: detail.clientY,
          ...(typeof detail.screenX === 'number' ? { screenX: detail.screenX } : {}),
          ...(typeof detail.screenY === 'number' ? { screenY: detail.screenY } : {}),
          keyboard: detail.keyboard,
          insertSide: insertSideForBlock(view, detail.blockIndex, detail.clientY),
          selectionAnchor: restoreBeforeBlock.selectionAnchor,
          selectionHead: restoreBeforeBlock.selectionHead,
          ...(gripBlockIndices.length > 0 ? { gripBlockIndices } : {}),
          spelling: null,
        });
      }
      const onEscapeDismissContext = (event: Event) => {
        if (!(event instanceof KeyboardEvent) || event.key !== 'Escape') {
          return;
        }
        const doc = view.dom.ownerDocument;
        if (doc.querySelector('[data-region="context-menu"]') === null) {
          return;
        }
        event.preventDefault();
        event.stopPropagation();
        requestContextMenuDismiss();
      };
      view.dom.ownerDocument.addEventListener('keydown', onEscapeDismissContext, true);
      view.dom.addEventListener(OPEN_GRIP_CONTEXT_MENU, onOpenGripContextMenu);
      function openContextMenuAtPointer(
        clientX: number,
        clientY: number,
        domTarget: EventTarget | null,
        screenX?: number,
        screenY?: number,
      ): void {
        try {
          const gripBeforeOpen = selectedBlockIndices(view.state);
          // The gray area around the page is outside the editor DOM. Selecting
          // the block there re-renders the toolbar and the native menu closes.
          const outsideEditor = domTarget instanceof Node && !view.dom.contains(domTarget);
          let target = resolveContextTarget(view, clientX, clientY, domTarget, false);
          if (outsideEditor && view.state.selection instanceof TextSelection) {
            target = { ...target, kind: 'text' };
          }
          const inTextContent = pointerInTextContent(domTarget);
          if (!outsideEditor && target.kind === 'table-cell') {
            armTableCellSelection(view, domTarget, target.blockIndex);
          } else if (
            !outsideEditor
            && gripBeforeOpen.length <= 1
            && target.kind === 'block'
            && target.blockIndex !== null
            && !inTextContent
            && !multiBlockGripIncludes(gripBeforeOpen, target.blockIndex)
            && !multiBlockSelectionIncludes(view.state, target.blockIndex)
          ) {
            const tr = selectBlockByIndex(view.state, target.blockIndex, false);
            if (tr !== null) {
              view.dispatch(markPreventEditorScrollToSelection(tr.setMeta('pointer', true)).setMeta('uiEvent', 'contextmenu'));
              clearNativeTextSelection(view);
            }
          }
          if (!outsideEditor) {
            lockGutterForBlockMenu(view, target, false);
          }
          const gripBlockIndices = gripBeforeOpen.length > 1
            ? gripBeforeOpen
            : selectedBlockIndices(view.state);
          stashContextMenuBlockIndices(
            view,
            gripBlockIndices.length > 0 ? gripBlockIndices : undefined,
          );
          void publishContextMenu(view, {
            tabId,
            ...target,
            ...(typeof screenX === 'number' ? { screenX } : {}),
            ...(typeof screenY === 'number' ? { screenY } : {}),
            ...(gripBlockIndices.length > 0 ? { gripBlockIndices } : {}),
          });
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
        // Block grips live outside the editor DOM; the gutter overlay owns their menu.
        if (event.target instanceof Element && event.target.closest('.block-handle-layer') !== null) {
          return;
        }
        const region = view.dom.closest('.page-region');
        if (!(region instanceof HTMLElement) || !region.contains(event.target)) {
          return;
        }
        event.preventDefault();
        event.stopPropagation();
        openContextMenuAtPointer(event.clientX, event.clientY, event.target, event.screenX, event.screenY);
      }
      const pageRegion = view.dom.closest('.page-region');
      pageRegion?.addEventListener('contextmenu', onPageRegionContextMenu, true);
      window.addEventListener(CONTEXT_MENU_RESTORE_FOCUS, onRestore);
      return {
        destroy() {
          view.dom.removeEventListener('contextmenu', onTableCellContextMenu, true);
          view.dom.ownerDocument.removeEventListener('keydown', onEscapeDismissContext, true);
          view.dom.removeEventListener(OPEN_GRIP_CONTEXT_MENU, onOpenGripContextMenu);
          pageRegion?.removeEventListener('contextmenu', onPageRegionContextMenu, true);
          window.removeEventListener(CONTEXT_MENU_RESTORE_FOCUS, onRestore);
        },
      };
    },
    filterTransaction(tr, state) {
      const held = heldTextSelection;
      if (held === null || tr.docChanged || !tr.selectionSet) {
        return true;
      }
      const selection = state.selection;
      if (!(selection instanceof TextSelection) || selection.empty) {
        return true;
      }
      if (selection.anchor !== held.anchor || selection.head !== held.head) {
        return true;
      }
      return tr.selection.anchor === held.anchor && tr.selection.head === held.head;
    },
    props: {
      handleDOMEvents: {
        mousedown(view, event) {
          rememberTextSelection(view, event);
          return false;
        },
        contextmenu(view, event) {
          if (!(event instanceof MouseEvent)) {
            return false;
          }
          const cellTarget = menuEventElement(event.target);
          if (cellTarget !== null && cellTarget.closest('[data-table-cell]') !== null) {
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
        lockGutterForBlockMenu(view, target, false);
        void publishContextMenu(view, { tabId, ...target });
        return true;
      },
    },
  });
}