import type { Command, EditorState, Transaction } from 'prosemirror-state';
import { markCloseHistoryGroup } from '../../editor/history/groups.js';
import {
  DEFAULT_HIGHLIGHT_COLOR,
  DEFAULT_TEXT_COLOR,
  alignmentFromMenuId,
  fontFamilyFromMenuId,
  fontSizeFromMenuId,
  pickedColor,
} from '../../editor/format/reference.js';
import { stringifyPayload } from '../structured/payload.js';
import { parseTablePayload, tablePayloadFromBlock } from './document.js';
import { blockStartPos } from './position.js';
import {
  clearFormattingOnRange,
  formatMarkFromMenuId,
  setAlignOnRange,
  setFontFamilyOnRange,
  setFontSizeOnRange,
  setHighlightOnRange,
  setTextColorOnRange,
  toggleMarkOnRange,
} from './format.js';
import { setTableSelection, tableSelectionRange, tableSelectionState } from './selection.js';
import type { StructureChange } from '../../../shared/table/math/types.js';

function replaceTableFromRange(
  state: EditorState,
  blockIndex: number,
  updater: (table: ReturnType<typeof parseTablePayload>) => ReturnType<typeof parseTablePayload>,
): Transaction | null {
  const node = state.doc.child(blockIndex);
  if (node.type.name !== 'structured_block' || node.attrs.blockType !== 'table') {
    return null;
  }
  const table = parseTablePayload(node.attrs);
  if (table === null) {
    return null;
  }
  const next = updater(table);
  if (next === null) {
    return null;
  }
  const pos = blockStartPos(state.doc, blockIndex);
  const payload = stringifyPayload(tablePayloadFromBlock(next as never));
  return state.tr.setNodeMarkup(pos, undefined, {
    ...node.attrs,
    payload,
  });
}

function withPreservedSelection(
  state: EditorState,
  tr: Transaction | null,
  dispatch: ((tr: Transaction) => void) | undefined,
): boolean {
  if (tr === null) {
    return false;
  }
  const { active, anchor, head } = tableSelectionState(state);
  if (dispatch) {
    dispatch(setTableSelection(markCloseHistoryGroup(tr), { active, anchor, head }));
  }
  return true;
}

export function tableFormatMenuCommand(menuId: string): Command | null {
  if (menuId === 'format-clear') {
    return (state, dispatch) => {
      const range = tableSelectionRange(state);
      if (range === null) {
        return false;
      }
      const tr = replaceTableFromRange(state, range.blockIndex, (table) => (
        table === null ? null : clearFormattingOnRange(table, range)
      ));
      return withPreservedSelection(state, tr, dispatch);
    };
  }
  const font = fontFamilyFromMenuId(menuId);
  if (font !== null) {
    return (state, dispatch) => {
      const range = tableSelectionRange(state);
      if (range === null) {
        return false;
      }
      const tr = replaceTableFromRange(state, range.blockIndex, (table) => (
        table === null ? null : setFontFamilyOnRange(table, range, font)
      ));
      return withPreservedSelection(state, tr, dispatch);
    };
  }
  const size = fontSizeFromMenuId(menuId);
  if (size !== null) {
    return (state, dispatch) => {
      const range = tableSelectionRange(state);
      if (range === null) {
        return false;
      }
      const tr = replaceTableFromRange(state, range.blockIndex, (table) => (
        table === null ? null : setFontSizeOnRange(table, range, size as never)
      ));
      return withPreservedSelection(state, tr, dispatch);
    };
  }
  const align = alignmentFromMenuId(menuId);
  if (align !== null) {
    return (state, dispatch) => {
      const range = tableSelectionRange(state);
      if (range === null) {
        return false;
      }
      const tr = replaceTableFromRange(state, range.blockIndex, (table) => (
        table === null ? null : setAlignOnRange(table, range, align)
      ));
      return withPreservedSelection(state, tr, dispatch);
    };
  }
  const textColor = pickedColor(menuId, 'format-text-color', DEFAULT_TEXT_COLOR);
  if (textColor !== null) {
    return (state, dispatch) => {
      const range = tableSelectionRange(state);
      if (range === null) {
        return false;
      }
      const tr = replaceTableFromRange(state, range.blockIndex, (table) => (
        table === null ? null : setTextColorOnRange(table, range, textColor)
      ));
      return withPreservedSelection(state, tr, dispatch);
    };
  }
  const highlight = pickedColor(menuId, 'format-highlight', DEFAULT_HIGHLIGHT_COLOR);
  if (highlight !== null) {
    return (state, dispatch) => {
      const range = tableSelectionRange(state);
      if (range === null) {
        return false;
      }
      const tr = replaceTableFromRange(state, range.blockIndex, (table) => (
        table === null ? null : setHighlightOnRange(table, range, highlight)
      ));
      return withPreservedSelection(state, tr, dispatch);
    };
  }
  const mark = formatMarkFromMenuId(menuId);
  if (mark === null) {
    return null;
  }
  return (state, dispatch) => {
    const range = tableSelectionRange(state);
    if (range === null) {
      return false;
    }
    const tr = replaceTableFromRange(state, range.blockIndex, (table) => (
      table === null ? null : toggleMarkOnRange(table, range, mark)
    ));
    return withPreservedSelection(state, tr, dispatch);
  };
}

export function tableFormatKeymap(): Record<string, Command> {
  const entries: Record<string, Command> = {};
  for (const menuId of [
    'format-bold',
    'format-italic',
    'format-underline',
    'format-strikethrough',
    'format-code',
    'format-clear',
  ]) {
    const command = tableFormatMenuCommand(menuId);
    if (command === null) {
      continue;
    }
    const wrapped: Command = (state, dispatch) => {
      if (tableSelectionRange(state) === null) {
        return false;
      }
      return command(state, dispatch);
    };
    if (menuId === 'format-bold') {
      entries['Mod-b'] = wrapped;
    } else if (menuId === 'format-italic') {
      entries['Mod-i'] = wrapped;
    } else if (menuId === 'format-underline') {
      entries['Mod-u'] = wrapped;
    } else if (menuId === 'format-strikethrough') {
      entries['Mod-Shift-x'] = wrapped;
    } else if (menuId === 'format-clear') {
      entries['Mod-Space'] = wrapped;
      entries['Mod-\\'] = wrapped;
    }
  }
  return entries;
}

export function selectionAfterStructureChange(
  active: { blockIndex: number; row: number; col: number },
  change: StructureChange,
): { blockIndex: number; row: number; col: number } {
  const { blockIndex } = active;
  let { row, col } = active;
  const count = change.count ?? 1;
  if (change.kind === 'insert-rows') {
    const insertAt = change.row - 1;
    if (row >= insertAt) {
      row += count;
    }
  } else if (change.kind === 'delete-rows') {
    const deleteAt = change.row - 1;
    if (row >= deleteAt && row < deleteAt + count) {
      row = Math.max(0, deleteAt - 1);
    } else if (row >= deleteAt + count) {
      row -= count;
    }
  } else if (change.kind === 'insert-columns') {
    const insertAt = change.column - 1;
    if (col >= insertAt) {
      col += count;
    }
  } else if (change.kind === 'delete-columns') {
    const deleteAt = change.column - 1;
    if (col >= deleteAt && col < deleteAt + count) {
      col = Math.max(0, deleteAt - 1);
    } else if (col >= deleteAt + count) {
      col -= count;
    }
  }
  return { blockIndex, row, col };
}