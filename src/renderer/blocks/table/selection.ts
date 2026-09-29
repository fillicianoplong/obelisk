import { NodeSelection, Plugin, PluginKey, TextSelection } from 'prosemirror-state';
import type { EditorState, Transaction } from 'prosemirror-state';
import type { EditorView } from 'prosemirror-view';
import { caretInsideBlock, insertTextBlock } from '../../editor/block-commands.js';
import { blockIndexAtPos } from '../../editor/block-handle-plugin.js';
import { newBlockId } from '../../editor/block-id.js';
import { posAtCoordsForEditor } from '../../editor/layout/page-pointer.js';
import { landCaretBesideExitBlockCommand, textCaretBesideExitBlock } from '../../editor/structured-block-caret.js';
import {
  bindBubblePortalListeners,
  syncPortaledBubbles,
  unbindBubblePortalListeners,
} from '../bubble/bubble-portal.js';
import { bubbleInteractionTarget } from '../bubble/block-focus.js';
import { imageMenuCommand } from '../image/commands.js';

export interface TableCellAddress {
  blockIndex: number;
  row: number;
  col: number;
}

export interface TableSelectionState {
  active: TableCellAddress | null;
  anchor: TableCellAddress | null;
  head: TableCellAddress | null;
}

export interface TableCellRange {
  blockIndex: number;
  top: number;
  bottom: number;
  left: number;
  right: number;
}

export const tableSelectionKey = new PluginKey<TableSelectionState>('tableSelection');

const EMPTY: TableSelectionState = { active: null, anchor: null, head: null };

/** Suppress stale reaffirm timers after an intentional click outside the table. */
let tableOutsideDismissedAt = 0;

let suppressStructuredSelectUntil = 0;

let lastPointerClient = { x: 0, y: 0 };

export function suppressStructuredBlockSelect(ms = 150): void {
  suppressStructuredSelectUntil = Date.now() + ms;
}

function tryDrawOnImageAt(view: EditorView, x: number, y: number): boolean {
  if (x === 0 && y === 0) {
    return false;
  }
  const doc = view.dom.ownerDocument;
  for (const btn of doc.querySelectorAll<HTMLButtonElement>('button[aria-label^="Draw on image"]')) {
    const rect = btn.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) {
      continue;
    }
    if (x >= rect.left - 2 && x <= rect.right + 2 && y >= rect.top - 2 && y <= rect.bottom + 2) {
      suppressStructuredBlockSelect(250);
      return imageMenuCommand('image-draw')?.(view.state, view.dispatch, view) === true;
    }
  }
  return false;
}

const TABLE_BUBBLE_SUPPRESSED_ATTR = 'data-table-bubble-suppressed';

export function tableBubbleSuppressedByOutsideClick(view: EditorView): boolean {
  return view.dom.ownerDocument.documentElement.hasAttribute(TABLE_BUBBLE_SUPPRESSED_ATTR);
}

export function setTableBubbleOutsideSuppressed(view: EditorView, suppressed: boolean): void {
  const doc = view.dom.ownerDocument;
  const root = doc.documentElement;
  if (suppressed) {
    root.setAttribute(TABLE_BUBBLE_SUPPRESSED_ATTR, 'true');
    const portaled = doc.querySelector<HTMLElement>('.bubble-layer .bubble[aria-label="Table"]');
    portaled?.classList.remove('bubble--shown');
  } else {
    root.removeAttribute(TABLE_BUBBLE_SUPPRESSED_ATTR);
  }
}

export function clearTableBubbleOutsideSuppression(view: EditorView): void {
  setTableBubbleOutsideSuppressed(view, false);
}

export function tableSelectionState(state: EditorState): TableSelectionState {
  return tableSelectionKey.getState(state) ?? EMPTY;
}

function sameAddress(a: TableCellAddress, b: TableCellAddress): boolean {
  return a.blockIndex === b.blockIndex && a.row === b.row && a.col === b.col;
}

export function tableSelectionRange(state: EditorState): TableCellRange | null {
  const { anchor, head } = tableSelectionState(state);
  if (anchor === null || head === null) {
    return null;
  }
  if (anchor.blockIndex !== head.blockIndex) {
    return null;
  }
  return {
    blockIndex: anchor.blockIndex,
    top: Math.min(anchor.row, head.row),
    bottom: Math.max(anchor.row, head.row),
    left: Math.min(anchor.col, head.col),
    right: Math.max(anchor.col, head.col),
  };
}

export function tableRangeIsMultiCell(state: EditorState): boolean {
  const range = tableSelectionRange(state);
  if (range === null) {
    return false;
  }
  return range.top !== range.bottom || range.left !== range.right;
}

export type TableSelectionInput =
  | TableCellAddress
  | null
  | {
    active: TableCellAddress | null;
    anchor?: TableCellAddress | null;
    head?: TableCellAddress | null;
  };

function normalizeSelectionInput(input: TableSelectionInput): TableSelectionState {
  if (input === null) {
    return EMPTY;
  }
  if ('blockIndex' in input && 'row' in input && 'col' in input && !('active' in input)) {
    return { active: input, anchor: input, head: input };
  }
  const record = input as {
    active: TableCellAddress | null;
    anchor?: TableCellAddress | null;
    head?: TableCellAddress | null;
  };
  const active = record.active;
  if (active === null) {
    return EMPTY;
  }
  const anchor = record.anchor ?? active;
  const head = record.head ?? active;
  if (anchor.blockIndex !== head.blockIndex) {
    return { active, anchor: active, head: active };
  }
  return { active, anchor, head };
}

export function setTableSelection(
  tr: Transaction,
  input: TableSelectionInput,
): Transaction {
  return tr.setMeta(tableSelectionKey, normalizeSelectionInput(input));
}

function cellInRange(range: TableCellRange, row: number, col: number): boolean {
  return row >= range.top && row <= range.bottom && col >= range.left && col <= range.right;
}

function paintTableSelectionInDom(root: ParentNode, state: EditorState): void {
  const range = tableSelectionRange(state);
  for (const block of root.querySelectorAll<HTMLElement>('.table-block')) {
    for (const cell of block.querySelectorAll<HTMLElement>('[data-table-cell]')) {
      cell.classList.remove('table-cell-in-range');
      cell.classList.remove('table-cell-range-anchor');
      const row = Number(cell.dataset.row);
      const col = Number(cell.dataset.col);
      if (!Number.isInteger(row) || !Number.isInteger(col) || range === null) {
        continue;
      }
      if (cellInRange(range, row, col)) {
        cell.classList.add('table-cell-in-range');
      }
    }
    const { anchor, head } = tableSelectionState(state);
    if (anchor !== null && head !== null && sameAddress(anchor, head)) {
      const anchorEl = block.querySelector<HTMLElement>(
        `[data-table-cell][data-row="${anchor.row}"][data-col="${anchor.col}"]`,
      );
      anchorEl?.classList.add('table-cell-range-anchor');
    }
  }
}

function shouldClearTableSelectionOnEditorChange(
  state: EditorState,
  transactions: readonly Transaction[],
): boolean {
  const tableSel = tableSelectionState(state);
  if (tableSel.active === null) {
    return false;
  }
  if (transactions.some((tr) => tr.getMeta(tableSelectionKey) !== undefined)) {
    return false;
  }
  if (transactions.some((tr) => tr.getMeta('tablePointer') === true || tr.getMeta('tableFocusCell') === true)) {
    return false;
  }
  if (!transactions.some((tr) => tr.selectionSet || tr.docChanged)) {
    return false;
  }
  const selection = state.selection;
  if (selection instanceof NodeSelection) {
    const blockIndex = state.doc.resolve(selection.from).index(0);
    return blockIndex !== tableSel.active.blockIndex;
  }
  return false;
}

export function reaffirmTableSelection(view: EditorView, head: TableCellAddress): void {
  const current = tableSelectionState(view.state);
  if (current.active === null) {
    if (Date.now() - tableOutsideDismissedAt < 500) {
      return;
    }
    view.dispatch(
      setTableSelection(view.state.tr, {
        active: head,
        anchor: head,
        head,
      }).setMeta('tablePointer', true),
    );
    syncPortaledBubbles(view);
    return;
  }
  if (sameAddress(current.active, head)) {
    syncPortaledBubbles(view);
    return;
  }
  view.dispatch(
    setTableSelection(view.state.tr, {
      active: head,
      anchor: current.anchor ?? head,
      head,
    }).setMeta('tablePointer', true),
  );
  syncPortaledBubbles(view);
}

function tableBlockIndexFromNodeSelection(state: EditorState): number | null {
  const { selection } = state;
  if (!(selection instanceof NodeSelection)) {
    return null;
  }
  const blockIndex = state.doc.resolve(selection.from).index(0);
  const node = state.doc.child(blockIndex);
  if (node.type.name === 'structured_block' && node.attrs.blockType === 'table') {
    return blockIndex;
  }
  return null;
}

function moveSelectionOutsideTableFromDoc(
  doc: EditorState['doc'],
  tableBlockIndex: number,
  tr: Transaction,
): Transaction {
  const afterCaret = textCaretBesideExitBlock(doc, tableBlockIndex, 'after');
  if (afterCaret !== null) {
    return tr.setSelection(TextSelection.create(doc, afterCaret));
  }
  const beforeCaret = textCaretBesideExitBlock(doc, tableBlockIndex, 'before');
  if (beforeCaret !== null) {
    return tr.setSelection(TextSelection.create(doc, beforeCaret));
  }
  const insertTr = insertTextBlock(tr, 'paragraph', newBlockId, { after: tableBlockIndex });
  const blockIndex = tableBlockIndex + 1;
  return insertTr.setSelection(caretInsideBlock(insertTr.doc, blockIndex, 0)).scrollIntoView();
}

function moveSelectionOutsideTable(
  view: EditorView,
  event: Event,
  tableBlockIndex: number,
  tr: Transaction,
): Transaction {
  if (event instanceof MouseEvent) {
    const hit = posAtCoordsForEditor(view, event.clientX, event.clientY);
    if (hit !== null) {
      const clickedBlock = blockIndexAtPos(view.state.doc, hit.pos);
      const $pos = view.state.doc.resolve(hit.pos);
      if (clickedBlock !== tableBlockIndex && $pos.parent.isTextblock) {
        return tr.setSelection(TextSelection.near($pos));
      }
    }
  }
  return moveSelectionOutsideTableFromDoc(view.state.apply(tr).doc, tableBlockIndex, tr);
}

function blockStartPosForIndex(doc: EditorState['doc'], blockIndex: number): number {
  let pos = 0;
  for (let i = 0; i < blockIndex; i += 1) {
    pos += doc.child(i).nodeSize;
  }
  return pos;
}

function selectStructuredBlockAtPointer(view: EditorView, event: Event): boolean {
  if (!(event instanceof MouseEvent) || event.button !== 0) {
    return false;
  }
  if (Date.now() < suppressStructuredSelectUntil) {
    return false;
  }
  if (event.target instanceof Element && bubbleInteractionTarget(event.target)) {
    return false;
  }
  const px = event.clientX > 0 ? event.clientX : lastPointerClient.x;
  const py = event.clientY > 0 ? event.clientY : lastPointerClient.y;
  const top = view.dom.ownerDocument.elementFromPoint(px, py);
  if (top instanceof Element && bubbleInteractionTarget(top)) {
    return false;
  }
  const hit = posAtCoordsForEditor(view, px, py);
  let clickedIndex: number | null = hit !== null ? blockIndexAtPos(view.state.doc, hit.pos) : null;
  if (clickedIndex === null && top instanceof Element) {
    const host = top.closest('.diagram-block, .drawing-block, .image-block');
    if (host instanceof HTMLElement) {
      const domPos = view.posAtDOM(host, 0);
      if (domPos >= 0) {
        clickedIndex = view.state.doc.resolve(domPos).index(0);
      }
    }
  }
  if (clickedIndex === null) {
    return false;
  }
  const node = view.state.doc.child(clickedIndex);
  if (node.type.name !== 'structured_block') {
    return false;
  }
  const blockType = node.attrs.blockType;
  if (blockType === 'table' || typeof blockType !== 'string') {
    return false;
  }
  const nodePos = blockStartPosForIndex(view.state.doc, clickedIndex);
  const sel = view.state.selection;
  if (sel instanceof NodeSelection && sel.from === nodePos) {
    return false;
  }
  view.dispatch(
    view.state.tr.setSelection(NodeSelection.create(view.state.doc, nodePos)).setMeta('pointer', true),
  );
  view.focus();
  clearTableBubbleOutsideSuppression(view);
  return true;
}

function pointerInsideTableBlock(view: EditorView, event: Event): boolean {
  if (!(event instanceof MouseEvent)) {
    return false;
  }
  for (const table of view.dom.querySelectorAll<HTMLElement>('.table-block')) {
    const rect = table.getBoundingClientRect();
    if (
      event.clientX >= rect.left
      && event.clientX <= rect.right
      && event.clientY >= rect.top
      && event.clientY <= rect.bottom
    ) {
      return true;
    }
  }
  return false;
}

function clearTableSelectionIfOutside(view: EditorView, event: Event): boolean {
  if (pointerInsideTableBlock(view, event)) {
    return false;
  }
  const target = event.target;
  if (target instanceof Element) {
    if (target.closest('.block-handle') !== null) {
      return false;
    }
    if (bubbleInteractionTarget(target)) {
      return false;
    }
  }
  const tableHost = view.dom.querySelector('.table-block');
  if (tableHost === null) {
    const portaledTable = view.dom.ownerDocument.querySelector(
      '.bubble-layer .bubble[aria-label="Table"]',
    );
    if (portaledTable === null) {
      return false;
    }
    setTableBubbleOutsideSuppressed(view, true);
    syncPortaledBubbles(view);
    return true;
  }
  setTableBubbleOutsideSuppressed(view, true);
  const tableSel = tableSelectionState(view.state);
  const nodeTableIndex = tableBlockIndexFromNodeSelection(view.state);
  const tableBlockIndex = tableSel.active?.blockIndex ?? nodeTableIndex ?? null;
  if (tableBlockIndex === null) {
    view.dispatch(setTableSelection(view.state.tr, null));
    syncPortaledBubbles(view);
    return true;
  }
  if (event instanceof MouseEvent) {
    const hit = posAtCoordsForEditor(view, event.clientX, event.clientY);
    if (hit !== null) {
      const clickedIndex = blockIndexAtPos(view.state.doc, hit.pos);
      if (clickedIndex !== tableBlockIndex) {
        const clicked = view.state.doc.child(clickedIndex);
        const blockType = clicked.attrs.blockType;
        if (typeof blockType === 'string' && blockType !== 'table') {
          tableOutsideDismissedAt = Date.now();
          let tr = setTableSelection(view.state.tr, null);
          tr = tr.setSelection(NodeSelection.create(tr.doc, blockStartPosForIndex(tr.doc, clickedIndex))).setMeta(
            'pointer',
            true,
          );
          view.dispatch(tr);
          clearTableBubbleOutsideSuppression(view);
          syncPortaledBubbles(view);
          return true;
        }
      }
    }
  }
  tableOutsideDismissedAt = Date.now();
  view.dispatch(setTableSelection(view.state.tr, null));
  const beside =
    landCaretBesideExitBlockCommand(tableBlockIndex, 'before')(view.state, view.dispatch, view)
    || landCaretBesideExitBlockCommand(tableBlockIndex, 'after')(view.state, view.dispatch, view);
  if (!beside) {
    let tr = setTableSelection(view.state.tr, null);
    tr = moveSelectionOutsideTable(view, event, tableBlockIndex, tr);
    view.dispatch(tr);
  }
  const active = view.dom.ownerDocument.activeElement;
  if (active instanceof HTMLElement && active.closest('.table-block') !== null) {
    active.blur();
  }
  syncPortaledBubbles(view);
  return true;
}

export function tableSelectionPlugin(): Plugin {
  return new Plugin({
    key: tableSelectionKey,
    props: {
      handleClickOn(view, _pos, node, nodePos, event) {
        if (Date.now() < suppressStructuredSelectUntil) {
          return false;
        }
        if (event.button !== 0) {
          return false;
        }
        if (node.type.name !== 'structured_block') {
          return false;
        }
        const blockType = node.attrs.blockType;
        if (blockType === 'table' || typeof blockType !== 'string') {
          return false;
        }
        if (event.target instanceof Element && bubbleInteractionTarget(event.target)) {
          return false;
        }
        const top = view.dom.ownerDocument.elementFromPoint(event.clientX, event.clientY);
        if (top instanceof Element && bubbleInteractionTarget(top)) {
          return false;
        }
        view.dispatch(
          view.state.tr.setSelection(NodeSelection.create(view.state.doc, nodePos)).setMeta('pointer', true),
        );
        view.focus();
        clearTableBubbleOutsideSuppression(view);
        return true;
      },
      handleDOMEvents: {
        mousemove(_view, event) {
          if (event instanceof MouseEvent) {
            lastPointerClient = { x: event.clientX, y: event.clientY };
          }
          return false;
        },
        mousedown(view, event) {
          if (event.button !== 0) {
            return false;
          }
          clearTableSelectionIfOutside(view, event);
          return false;
        },
        click(view, event) {
          if (event.button !== 0) {
            return false;
          }
          if (event instanceof MouseEvent) {
            const x = event.clientX || lastPointerClient.x;
            const y = event.clientY || lastPointerClient.y;
            if (tryDrawOnImageAt(view, x, y)) {
              event.preventDefault();
              return false;
            }
          }
          clearTableSelectionIfOutside(view, event);
          return false;
        },
        mouseup(view, event) {
          if (event.button !== 0) {
            return false;
          }
          if (event instanceof MouseEvent) {
            if (event.clientX !== 0 || event.clientY !== 0) {
              lastPointerClient = { x: event.clientX, y: event.clientY };
            }
            selectStructuredBlockAtPointer(view, event);
          }
          clearTableSelectionIfOutside(view, event);
          return false;
        },
      },
    },
    state: {
      init: (): TableSelectionState => EMPTY,
      apply(tr, value: TableSelectionState): TableSelectionState {
        const meta = tr.getMeta(tableSelectionKey) as TableSelectionState | undefined;
        if (meta !== undefined) {
          return meta;
        }
        return value;
      },
    },
    appendTransaction(transactions, _oldState, newState) {
      if (Date.now() - tableOutsideDismissedAt < 500) {
        const nodeIdx = tableBlockIndexFromNodeSelection(newState);
        if (nodeIdx !== null) {
          let tr = setTableSelection(newState.tr, null);
          tr = moveSelectionOutsideTableFromDoc(newState.doc, nodeIdx, tr);
          return tr;
        }
      }
      if (!shouldClearTableSelectionOnEditorChange(newState, transactions)) {
        return null;
      }
      return setTableSelection(newState.tr, null);
    },
    view(view: EditorView) {
      const doc = view.dom.ownerDocument;
      const onDocMouseDownCapture = (event: Event) => {
        if (event instanceof MouseEvent) {
          lastPointerClient = { x: event.clientX, y: event.clientY };
          if (tryDrawOnImageAt(view, event.clientX, event.clientY)) {
            event.preventDefault();
          }
        }
        clearTableSelectionIfOutside(view, event);
      };
      const onDocMouseUpCapture = (event: Event) => {
        if (!(event instanceof MouseEvent) || event.button !== 0) {
          return;
        }
        const x = event.clientX || lastPointerClient.x;
        const y = event.clientY || lastPointerClient.y;
        if (!tryDrawOnImageAt(view, x, y)) {
          selectStructuredBlockAtPointer(view, event);
        }
      };
      const onEditorMouseDownCapture = (event: Event) => {
        if (event instanceof MouseEvent && event.button === 0) {
          lastPointerClient = { x: event.clientX, y: event.clientY };
          tryDrawOnImageAt(view, event.clientX, event.clientY);
        }
      };
      doc.addEventListener('mousedown', onDocMouseDownCapture, true);
      doc.addEventListener('mouseup', onDocMouseUpCapture, true);
      view.dom.addEventListener('mousedown', onEditorMouseDownCapture, true);
      paintTableSelectionInDom(view.dom, view.state);
      bindBubblePortalListeners(view);
      syncPortaledBubbles(view);
      return {
        update(nextView, prevState) {
          const active = tableSelectionState(nextView.state).active;
          if (active !== null && !prevState.selection.eq(nextView.state.selection)) {
            let blockIndex: number | null = null;
            const sel = nextView.state.selection;
            if (sel instanceof TextSelection) {
              blockIndex = sel.$from.index(0);
            } else if (sel instanceof NodeSelection) {
              blockIndex = nextView.state.doc.resolve(sel.from).index(0);
            }
            if (blockIndex !== null && blockIndex !== active.blockIndex) {
              nextView.dispatch(setTableSelection(nextView.state.tr, null));
              syncPortaledBubbles(nextView);
            }
          }
          const prev = tableSelectionState(prevState);
          const next = tableSelectionState(nextView.state);
          if (
            prev.active?.blockIndex !== next.active?.blockIndex
            || prev.active?.row !== next.active?.row
            || prev.active?.col !== next.active?.col
            || prev.anchor?.row !== next.anchor?.row
            || prev.anchor?.col !== next.anchor?.col
            || prev.head?.row !== next.head?.row
            || prev.head?.col !== next.head?.col
          ) {
            paintTableSelectionInDom(nextView.dom, nextView.state);
          }
          syncPortaledBubbles(nextView);
        },
        destroy() {
          doc.removeEventListener('mousedown', onDocMouseDownCapture, true);
          doc.removeEventListener('mouseup', onDocMouseUpCapture, true);
          view.dom.removeEventListener('mousedown', onEditorMouseDownCapture, true);
          unbindBubblePortalListeners(view);
        },
      };
    },
  });
}