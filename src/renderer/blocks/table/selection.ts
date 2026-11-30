import { Plugin, PluginKey } from 'prosemirror-state';
import type { EditorState, Transaction } from 'prosemirror-state';
import type { EditorView } from 'prosemirror-view';
import {
  bindBubblePortalListeners,
  syncPortaledBubbles,
  unbindBubblePortalListeners,
} from '../bubble/bubble-portal.js';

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

export function tableSelectionPlugin(): Plugin {
  return new Plugin({
    key: tableSelectionKey,
    state: {
      init: (): TableSelectionState => EMPTY,
      apply(tr, value: TableSelectionState): TableSelectionState {
        const meta = tr.getMeta(tableSelectionKey) as TableSelectionState | undefined;
        if (meta !== undefined) {
          return meta;
        }
        if (tr.docChanged) {
          return EMPTY;
        }
        return value;
      },
    },
    view(view: EditorView) {
      paintTableSelectionInDom(view.dom, view.state);
      bindBubblePortalListeners(view);
      syncPortaledBubbles(view);
      return {
        update(nextView, prevState) {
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