import { redo, undo } from 'prosemirror-history';
import type { Command, EditorState } from 'prosemirror-state';
import { insertTextBlock } from './block-commands.js';
import { blockPosAtIndex } from './block-handle-plugin.js';
import { finishStructuredBlockInsert, withTrailingParagraphAfterStructured } from './structured-block-trailing.js';
import type { TextBlockKind } from './schema/index.js';
import { newBlockId } from './block-id.js';
import { applyBlockMenuAction, blockMenuActionEnabled, insertBlockMenuCommand } from './block-gutter.js';
import {
  blockMenuLockIndex,
  caretBlockIndex,
  selectAllBlocksCommand,
  selectedBlockIndices,
  selectedBlockRange,
} from './block-handle-plugin.js';
import {
  deleteSelectedBlocksCommand,
  duplicateBlocksCommand,
  moveBlocksDownCommand,
  moveBlocksUpCommand,
} from './block-move-commands.js';
import { formatMenuCommand } from './format-commands.js';
import { insertPageBreakCommand } from './keymap/editor-keys.js';
import { dateTimeMenuCommand } from './date-time/commands.js';
import { linkMenuCommand } from './link/commands.js';
import { copyMenuCommand } from '../clipboard/editor-copy.js';
import { pasteMenuCommand } from '../clipboard/editor-paste.js';
import { canvasCommandEnabled, canvasMenuCommand } from '../blocks/canvas/commands.js';
import { insertDiagramCommand } from '../blocks/diagram/commands.js';
import { insertEquationCommand } from '../blocks/equation/commands.js';
import { imageCommandEnabled, imageMenuCommand } from '../blocks/image/commands.js';
import { drawingCommandEnabled, drawingMenuCommand } from '../blocks/drawing/commands.js';
import { signatureCommandEnabled, signatureMenuCommand } from '../blocks/signature/commands.js';
import { tableCommandEnabled, tableMenuCommand } from '../blocks/table/commands.js';
import { columnsCommandEnabled, columnsMenuCommand } from '../blocks/columns/commands.js';
import { blockGutterMenuCommand } from './block-gutter.js';

import type { EditorView } from 'prosemirror-view';

/** Shared with structured blocks; formatMenuCommand picks paragraph vs block layout. */
const FORMAT_LAYOUT_MENU_IDS = new Set([
  'format-align-left',
  'format-align-center',
  'format-align-right',
  'format-indent-increase',
  'format-indent-decrease',
]);

function blockCommandIndex(state: EditorState, view?: EditorView): number {
  if (view !== undefined) {
    const locked = blockMenuLockIndex(view);
    if (locked !== null) {
      return locked;
    }
  }
  const indices = selectedBlockIndices(state);
  if (indices.length > 0) {
    return indices[0];
  }
  const range = selectedBlockRange(state);
  if (range !== null) {
    return range.from;
  }
  return caretBlockIndex(state);
}

const INSERT_KIND: Record<string, { kind: TextBlockKind; level?: number } | null> = {
  'insert-text': { kind: 'paragraph' },
  'insert-heading-1': { kind: 'heading', level: 1 },
  'insert-heading-2': { kind: 'heading', level: 2 },
  'insert-heading-3': { kind: 'heading', level: 3 },
  'insert-bulleted': { kind: 'bulleted-list' },
  'insert-numbered': { kind: 'numbered-list' },
  'insert-checklist': { kind: 'checklist' },
  'insert-quote': { kind: 'quote' },
  'insert-code': { kind: 'code' },
  'insert-horizontal': { kind: 'divider' },
  'insert-page-break': { kind: 'page-break' },
  'insert-columns': null,
};

export function editorMenuCommand(menuId: string): Command | null {
  const canvasCommand = canvasMenuCommand(menuId);
  if (canvasCommand !== null) {
    return canvasCommand;
  }
  const signatureCommand = signatureMenuCommand(menuId);
  if (signatureCommand !== null && !FORMAT_LAYOUT_MENU_IDS.has(menuId)) {
    return signatureCommand;
  }
  const imageCommand = imageMenuCommand(menuId);
  if (imageCommand !== null) {
    return imageCommand;
  }
  const columnsCommand = columnsMenuCommand(menuId);
  if (columnsCommand !== null) {
    return columnsCommand;
  }
  const drawingCommand = drawingMenuCommand(menuId);
  if (drawingCommand !== null) {
    return drawingCommand;
  }
  const tableCommand = tableMenuCommand(menuId);
  if (tableCommand !== null) {
    return tableCommand;
  }
  const linkCommand = linkMenuCommand(menuId);
  if (linkCommand !== null) {
    return linkCommand;
  }
  const dateTimeCommand = dateTimeMenuCommand(menuId);
  if (dateTimeCommand !== null) {
    return dateTimeCommand;
  }
  if (menuId === 'edit-undo') {
    return undo;
  }
  if (menuId === 'edit-redo') {
    return redo;
  }
  if (menuId === 'edit-cut') {
    return copyMenuCommand(true);
  }
  if (menuId === 'edit-copy') {
    return copyMenuCommand(false);
  }
  if (menuId === 'edit-paste') {
    return pasteMenuCommand(false);
  }
  if (menuId === 'edit-paste-plain') {
    return pasteMenuCommand(true);
  }
  if (menuId === 'edit-select-all') {
    return selectAllBlocksCommand();
  }
  if (menuId === 'edit-duplicate') {
    return duplicateBlocksCommand();
  }
  if (menuId === 'block-delete') {
    return deleteSelectedBlocksCommand();
  }
  if (menuId === 'block-move-up') {
    return moveBlocksUpCommand();
  }
  if (menuId === 'block-move-down') {
    return moveBlocksDownCommand();
  }
  const insertedBlock = insertBlockMenuCommand(menuId);
  if (insertedBlock !== null) {
    return insertedBlock;
  }
  if (menuId === 'block-insert-above' || menuId === 'block-insert-below') {
    return (state, dispatch, view) => applyBlockMenuAction(
      state,
      blockCommandIndex(state, view),
      menuId,
      dispatch,
      view,
    );
  }
  if (menuId === 'insert-page-break') {
    return (state, dispatch, view) => insertPageBreakCommand()(state, dispatch === undefined ? undefined : (tr) => {
      dispatch(tr);
      view?.focus();
    }, view);
  }
  if (menuId === 'insert-equation') {
    return insertEquationCommand();
  }
  if (menuId === 'insert-diagram') {
    return insertDiagramCommand();
  }
  if (menuId === 'insert-columns') {
    return columnsMenuCommand('insert-columns');
  }
  const gutter = blockGutterMenuCommand(menuId);
  if (gutter !== null) {
    return gutter;
  }
  const insert = INSERT_KIND[menuId];
  if (insert !== undefined) {
    if (insert === null) {
      return null;
    }
    return (state, dispatch, view) => {
      const index = caretBlockIndex(state);
      let tr = insertTextBlock(state.tr, insert.kind, newBlockId, {
        after: index,
        level: insert.level,
      });
      const insertPos = blockPosAtIndex(tr.doc, index + 1);
      if (insert.kind === 'divider') {
        tr = withTrailingParagraphAfterStructured(tr, index + 1, newBlockId);
      } else if (insert.kind === 'code') {
        tr = finishStructuredBlockInsert(tr, insertPos, newBlockId);
      }
      if (dispatch) {
        dispatch(tr);
        view?.focus();
      }
      return true;
    };
  }
  return formatMenuCommand(menuId);
}

export function editorMenuCommandEnabled(state: EditorState, menuId: string): boolean {
  if (canvasCommandEnabled(state, menuId)) {
    return true;
  }
  if (signatureCommandEnabled(state, menuId)) {
    return true;
  }
  if (imageCommandEnabled(state, menuId)) {
    return true;
  }
  if (columnsCommandEnabled(state, menuId)) {
    return true;
  }
  if (drawingCommandEnabled(state, menuId)) {
    return true;
  }
  if (tableCommandEnabled(state, menuId)) {
    return true;
  }
  if (menuId === 'block-insert-above' || menuId === 'block-insert-below') {
    return blockMenuActionEnabled(state, blockCommandIndex(state), menuId);
  }
  const command = editorMenuCommand(menuId);
  if (command === null) {
    return false;
  }
  return command(state);
}