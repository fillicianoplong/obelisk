import { NodeSelection, Plugin, PluginKey, TextSelection } from 'prosemirror-state';
import type { Command, EditorState, Transaction } from 'prosemirror-state';
import type { EditorView } from 'prosemirror-view';
import { caretInsideBlock, insertTextBlock } from '../../editor/block-commands.js';
import { blockGripSelectionActive, blockIndexAtPos } from '../../editor/block-handle-plugin.js';
import { newBlockId } from '../../editor/block-id.js';
import { posAtCoordsForEditor } from '../../editor/layout/page-pointer.js';
import { landCaretBesideExitBlockCommand, textCaretBesideExitBlock } from '../../editor/structured-block-caret.js';
import { parseTablePayload } from './document.js';
import { cellPlainText } from './cell-text.js';
import {
  bindBubblePortalListeners,
  syncPortaledBubbles,
  unbindBubblePortalListeners,
} from '../bubble/bubble-portal.js';
import { bubbleInteractionTarget, isElementNode } from '../bubble/block-focus.js';
import { suppressPageFocusRing } from '../../shell/page-focus.js';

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

export const tableProgrammaticFocusKey = new PluginKey<TableCellAddress | null>('tableProgrammaticFocus');

const EMPTY: TableSelectionState = { active: null, anchor: null, head: null };

function focusTableCellInput(view: EditorView, address: TableCellAddress): void {
  for (const block of view.dom.querySelectorAll<HTMLElement>('.table-block')) {
    let index: number;
    try {
      index = view.state.doc.resolve(view.posAtDOM(block, 0)).index(0);
    } catch {
      continue;
    }
    if (index !== address.blockIndex) {
      continue;
    }
    block.classList.remove('ProseMirror-selectednode');
    const input = block.querySelector<HTMLElement>(
      `[data-table-cell][data-row="${address.row}"][data-col="${address.col}"] .table-cell-input`,
    );
    if (input === null) {
      return;
    }
    suppressPageFocusRing();
    const page = view.dom;
    if (page.ownerDocument.activeElement === page) {
      page.blur();
    }
    input.focus({ preventScroll: true });
    try {
      const selection = page.ownerDocument.getSelection?.();
      if (selection !== null && selection !== undefined) {
        const range = page.ownerDocument.createRange();
        range.selectNodeContents(input);
        if (typeof range.collapse === 'function') {
          range.collapse(true);
        }
        selection.removeAllRanges();
        selection.addRange(range);
      }
    } catch {
      // linkedom and some hosts omit full Selection APIs.
    }
    return;
  }
}

function scheduleProgrammaticTableCellFocus(view: EditorView, address: TableCellAddress): void {
  const run = () => {
    if (!view.isDestroyed) {
      focusTableCellInput(view, address);
    }
  };
  run();
  queueMicrotask(run);
  view.dom.ownerDocument.defaultView?.setTimeout(run, 0);
}

/** Suppress stale reaffirm timers after an intentional click outside the table. */
let tableOutsideDismissedAt = 0;

const TABLE_BUBBLE_SUPPRESSED_ATTR = 'data-table-bubble-suppressed';

const tablePressStartedInside = new WeakMap<EditorView, boolean>();

export function tableBubbleSuppressedByOutsideClick(view: EditorView): boolean {
  return view.dom.ownerDocument.documentElement.hasAttribute(TABLE_BUBBLE_SUPPRESSED_ATTR);
}

export function setTableBubbleOutsideSuppressed(view: EditorView, suppressed: boolean): void {
  const doc = view.dom.ownerDocument;
  const root = doc.documentElement;
  if (suppressed) {
    root.setAttribute(TABLE_BUBBLE_SUPPRESSED_ATTR, 'true');
    for (const bubble of doc.querySelectorAll<HTMLElement>('.bubble[aria-label="Table"]')) {
      bubble.classList.remove('bubble--shown');
      bubble.hidden = true;
    }
  } else {
    root.removeAttribute(TABLE_BUBBLE_SUPPRESSED_ATTR);
  }
}

export function clearTableBubbleOutsideSuppression(view: EditorView): void {
  setTableBubbleOutsideSuppressed(view, false);
}

export function tableSelectionKeymap(): Record<string, Command> {
  return {
    Escape: escapeTableNodeSelectionCommand(),
  };
}

function escapeTableNodeSelectionCommand(): Command {
  return (state, dispatch, view) => {
    if (!(state.selection instanceof NodeSelection)) {
      return false;
    }
    const blockIndex = state.doc.resolve(state.selection.from).index(0);
    const node = state.doc.child(blockIndex);
    if (node.type.name !== 'structured_block' || node.attrs.blockType !== 'table') {
      return false;
    }
    const head = { blockIndex, row: 0, col: 0 };
    if (dispatch) {
      dispatch(setTableSelection(state.tr, { active: head, anchor: head, head }));
      if (view !== undefined) {
        syncPortaledBubbles(view);
      }
    }
    return true;
  };
}

export function tableSelectionState(state: EditorState): TableSelectionState {
  return tableSelectionKey.getState(state) ?? EMPTY;
}

export function activeTableCellIsEmpty(state: EditorState): boolean {
  const { active } = tableSelectionState(state);
  if (active === null) {
    return false;
  }
  const block = state.doc.child(active.blockIndex);
  if (block.type.name !== 'structured_block' || block.attrs.blockType !== 'table') {
    return false;
  }
  const table = parseTablePayload(block.attrs);
  if (table === null) {
    return false;
  }
  const cell = table.rows[active.row]?.cells[active.col];
  if (cell === undefined) {
    return false;
  }
  return cellPlainText(cell).trim().length === 0;
}

function sameAddress(a: TableCellAddress, b: TableCellAddress): boolean {
  return a.blockIndex === b.blockIndex && a.row === b.row && a.col === b.col;
}

export function fullTableCellRange(state: EditorState, blockIndex: number): TableCellRange | null {
  if (blockIndex < 0 || blockIndex >= state.doc.childCount) {
    return null;
  }
  const node = state.doc.child(blockIndex);
  if (node.type.name !== 'structured_block' || node.attrs.blockType !== 'table') {
    return null;
  }
  const table = parseTablePayload(node.attrs);
  if (table === null || table.rows.length === 0) {
    return null;
  }
  let cols = 0;
  for (const row of table.rows) {
    cols = Math.max(cols, row.cells.length);
  }
  return {
    blockIndex,
    top: 0,
    left: 0,
    bottom: table.rows.length - 1,
    right: Math.max(0, cols - 1),
  };
}

export function tableSelectionRange(state: EditorState): TableCellRange | null {
  const { anchor, head } = tableSelectionState(state);
  if (anchor !== null && head !== null && anchor.blockIndex === head.blockIndex) {
    return {
      blockIndex: anchor.blockIndex,
      top: Math.min(anchor.row, head.row),
      bottom: Math.max(anchor.row, head.row),
      left: Math.min(anchor.col, head.col),
      right: Math.max(anchor.col, head.col),
    };
  }
  const nodeIndex = tableBlockIndexFromNodeSelection(state);
  if (nodeIndex === null) {
    return null;
  }
  return fullTableCellRange(state, nodeIndex);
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

export function paintTableSelectionInDom(root: ParentNode, state: EditorState): void {
  const range = tableSelectionRange(state);
  const paintRange = range !== null && tableRangeIsMultiCell(state);
  for (const block of root.querySelectorAll<HTMLElement>('.table-block')) {
    for (const cell of block.querySelectorAll<HTMLElement>('[data-table-cell]')) {
      cell.classList.remove('table-cell-in-range');
      cell.classList.remove('table-cell-range-anchor');
      const row = Number(cell.dataset.row);
      const col = Number(cell.dataset.col);
      if (!Number.isInteger(row) || !Number.isInteger(col) || !paintRange || range === null) {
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

function editorMenuChromeOpen(): boolean {
  if (typeof document === 'undefined') {
    return false;
  }
  return (
    document.querySelector('[data-region="context-menu"]') !== null
    || document.querySelector('.bubble.bubble--shown') !== null
  );
}

function shouldClearTableSelectionOnEditorChange(
  state: EditorState,
  transactions: readonly Transaction[],
): boolean {
  if (editorMenuChromeOpen()) {
    return false;
  }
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
  if (transactions.some((tr) => tr.getMeta('tableContextMenu') === true)) {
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

export function moveSelectionOutsideTableFromDoc(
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

function pointerHitsBubbleChrome(view: EditorView, event: MouseEvent): boolean {
  if (isElementNode(event.target) && bubbleInteractionTarget(event.target)) {
    return true;
  }
  const top = view.dom.ownerDocument.elementFromPoint(event.clientX, event.clientY);
  return isElementNode(top) && bubbleInteractionTarget(top);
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
  if (!(event instanceof MouseEvent)) {
    return false;
  }
  if (event.type === 'mouseup' && tablePressStartedInside.get(view) !== false) {
    return false;
  }
  if (pointerHitsBubbleChrome(view, event)) {
    return false;
  }
  const target = event.target;
  if (isElementNode(target) && target.closest('.block-handle') !== null) {
    return false;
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
    return false;
  }
  const tableSel = tableSelectionState(view.state);
  const nodeTableIndex = tableBlockIndexFromNodeSelection(view.state);
  const tableBlockIndex = tableSel.active?.blockIndex ?? nodeTableIndex ?? null;
  if (tableBlockIndex === null) {
    return false;
  }
  setTableBubbleOutsideSuppressed(view, true);
  if (event instanceof MouseEvent) {
    const hit = posAtCoordsForEditor(view, event.clientX, event.clientY);
    if (hit !== null) {
      const clickedIndex = blockIndexAtPos(view.state.doc, hit.pos);
      if (clickedIndex !== tableBlockIndex) {
        const clicked = view.state.doc.child(clickedIndex);
        const blockType = clicked.attrs.blockType;
        if (typeof blockType === 'string' && blockType !== 'table') {
          tableOutsideDismissedAt = Date.now();
          view.dispatch(setTableSelection(view.state.tr, null));
          clearTableBubbleOutsideSuppression(view);
          syncPortaledBubbles(view);
          return false;
        }
      }
    }
  }
  tableOutsideDismissedAt = Date.now();
  view.dispatch(setTableSelection(view.state.tr, null));
  paintTableSelectionInDom(view.dom, view.state);
  const beside =
    landCaretBesideExitBlockCommand(tableBlockIndex, 'before')(view.state, view.dispatch, view)
    || landCaretBesideExitBlockCommand(tableBlockIndex, 'after')(view.state, view.dispatch, view);
  if (!beside) {
    let tr = setTableSelection(view.state.tr, null);
    tr = moveSelectionOutsideTable(view, event, tableBlockIndex, tr);
    view.dispatch(tr);
  }
  const active = view.dom.ownerDocument.activeElement;
  if (isElementNode(active) && active.closest('.table-block') !== null) {
    active.blur();
  }
  syncPortaledBubbles(view);
  return false;
}

export function tableProgrammaticFocusPlugin(): Plugin {
  return new Plugin({
    key: tableProgrammaticFocusKey,
    state: {
      init: (): TableCellAddress | null => null,
      apply(tr, value: TableCellAddress | null): TableCellAddress | null {
        const meta = tr.getMeta(tableProgrammaticFocusKey) as TableCellAddress | null | undefined;
        if (meta !== undefined) {
          return meta;
        }
        return value;
      },
    },
  });
}

export function tableSelectionPlugin(): Plugin {
  return new Plugin({
    key: tableSelectionKey,
    props: {
      handleDOMEvents: {
        mousemove(view, event) {
          if (tableSelectionState(view.state).active !== null) {
            paintTableSelectionInDom(view.dom, view.state);
          }
          if (event.buttons !== 0) {
            return false;
          }
          if (pointerInsideTableBlock(view, event)) {
            clearTableBubbleOutsideSuppression(view);
            return false;
          }
          return false;
        },
        mousedown(view, event) {
          if (event.button !== 0) {
            return false;
          }
          if (pointerInsideTableBlock(view, event)) {
            clearTableBubbleOutsideSuppression(view);
            tablePressStartedInside.set(view, true);
            return false;
          }
          tablePressStartedInside.set(view, false);
          clearTableSelectionIfOutside(view, event);
          return false;
        },
        click(view, event) {
          if (event.button !== 0) {
            return false;
          }
          clearTableSelectionIfOutside(view, event);
          return false;
        },
        mouseup(view, event) {
          if (event.button !== 0) {
            return false;
          }
          if (tablePressStartedInside.get(view) === true) {
            tablePressStartedInside.set(view, false);
            return false;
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
      const nodeIdx = tableBlockIndexFromNodeSelection(newState);
      if (nodeIdx !== null && blockGripSelectionActive(newState)) {
        const full = fullTableCellRange(newState, nodeIdx);
        const current = tableSelectionState(newState);
        if (full !== null) {
          const coversTable = current.anchor !== null
            && current.head !== null
            && current.anchor.blockIndex === nodeIdx
            && current.head.blockIndex === nodeIdx
            && current.anchor.row === full.top
            && current.anchor.col === full.left
            && current.head.row === full.bottom
            && current.head.col === full.right;
          if (!coversTable) {
            const active = { blockIndex: nodeIdx, row: full.top, col: full.left };
            const anchor = { blockIndex: nodeIdx, row: full.top, col: full.left };
            const head = { blockIndex: nodeIdx, row: full.bottom, col: full.right };
            return setTableSelection(newState.tr, { active, anchor, head });
          }
        }
      }
      if (Date.now() - tableOutsideDismissedAt < 500) {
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
      paintTableSelectionInDom(view.dom, view.state);
      bindBubblePortalListeners(view);
      syncPortaledBubbles(view);
      return {
        update(nextView, prevState) {
          const pendingFocus = tableProgrammaticFocusKey.getState(nextView.state) ?? null;
          const prevPending = tableProgrammaticFocusKey.getState(prevState) ?? null;
          if (
            pendingFocus !== null
            && (prevPending === null
              || prevPending.blockIndex !== pendingFocus.blockIndex
              || prevPending.row !== pendingFocus.row
              || prevPending.col !== pendingFocus.col)
          ) {
            scheduleProgrammaticTableCellFocus(nextView, pendingFocus);
          }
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
              const pendingFocus = tableProgrammaticFocusKey.getState(nextView.state) ?? null;
              if (
                pendingFocus != null
                && pendingFocus.blockIndex === active.blockIndex
              ) {
                return;
              }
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
          unbindBubblePortalListeners(view);
        },
      };
    },
  });
}